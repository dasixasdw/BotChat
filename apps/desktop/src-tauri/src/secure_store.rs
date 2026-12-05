//! 系统级安全存储（M1-SEC）。
//!
//! 设计
//! ----
//! - 所有需要长期保存的敏感数据（登录会话、文件解密密钥、未来的 E2EE 私钥）放在
//!   同一个 JSON 仓库里，整体用 **Windows DPAPI（用户作用域 + 应用熵）** 加密后落盘：
//!   `%LOCALAPPDATA%\RoboChat\secure\vault.bin`；
//! - DPAPI 密文与当前 Windows 用户绑定：拷到其他账户/机器即使拿到文件也解不开；
//! - 前端只拿到 `get/set/remove/clear/available` 五个能力，明文只在进程内存里出现；
//! - 非 Windows 平台返回 `available=false`，前端自动退回 WebCrypto + IndexedDB 加密仓库
//!   （见 `apps/desktop/src/shared/secure-store/`）。
//!
//! 并发：应用有单实例保护（见 lib.rs），这里再用进程内互斥锁串行化读改写，避免竞态覆盖。

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

/// 仓库格式版本（升级时用于迁移）。
const VAULT_VERSION: u32 = 1;
/// 追加熵：同一用户的其他程序无法直接解开本应用的密文。
const ENTROPY: &[u8] = b"RoboChat.SecureStore.v1";
/// 单个 key 的长度上限（防滥用）。
const MAX_KEY_LEN: usize = 128;

static VAULT_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Default, Serialize, Deserialize)]
struct Vault {
    version: u32,
    #[serde(default)]
    entries: BTreeMap<String, String>,
}

fn lock_vault() -> MutexGuard<'static, ()> {
    // 互斥锁中毒时继续使用取值，避免一次 panic 让安全存储永久不可用
    VAULT_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn vault_path() -> Result<PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("TEMP").map(PathBuf::from))
        .ok_or_else(|| "无法确定本地应用数据目录（LOCALAPPDATA/TEMP 均不可用）".to_string())?;
    Ok(base.join("RoboChat").join("secure").join("vault.bin"))
}

fn validate_key(key: &str) -> Result<(), String> {
    if key.is_empty() {
        return Err("安全存储 key 不能为空".to_string());
    }
    if key.len() > MAX_KEY_LEN {
        return Err(format!("安全存储 key 过长（>{MAX_KEY_LEN} 字节）"));
    }
    if key.chars().any(char::is_control) {
        return Err("安全存储 key 不能包含控制字符".to_string());
    }
    Ok(())
}

fn load_vault() -> Result<Vault, String> {
    load_vault_at(&vault_path()?)
}

fn load_vault_at(path: &std::path::Path) -> Result<Vault, String> {
    let raw = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Vault {
                version: VAULT_VERSION,
                entries: BTreeMap::new(),
            })
        }
        Err(error) => return Err(format!("读取安全仓库失败：{error}")),
    };
    let plaintext = dpapi::unprotect(&raw, ENTROPY)?;
    let mut vault: Vault =
        serde_json::from_slice(&plaintext).map_err(|error| format!("安全仓库内容损坏：{error}"))?;
    if vault.version == 0 {
        vault.version = VAULT_VERSION;
    }
    Ok(vault)
}

fn save_vault(vault: &Vault) -> Result<(), String> {
    save_vault_at(&vault_path()?, vault)
}

fn save_vault_at(path: &std::path::Path, vault: &Vault) -> Result<(), String> {
    let directory = path
        .parent()
        .ok_or_else(|| "安全仓库路径缺少父目录".to_string())?;
    fs::create_dir_all(directory).map_err(|error| format!("创建安全仓库目录失败：{error}"))?;

    let plaintext =
        serde_json::to_vec(vault).map_err(|error| format!("序列化安全仓库失败：{error}"))?;
    let ciphertext = dpapi::protect(&plaintext, ENTROPY)?;

    // 先写临时文件再原子替换，避免掉电/崩溃留下半截密文
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, &ciphertext).map_err(|error| format!("写入安全仓库失败：{error}"))?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("替换安全仓库失败：{error}")
    })?;
    Ok(())
}

/// 当前平台是否具备系统级安全存储能力。
#[tauri::command]
pub fn secure_storage_available() -> bool {
    dpapi::available()
}

/// 读取一个条目；不存在返回 `None`。
#[tauri::command]
pub fn secure_storage_get(key: String) -> Result<Option<String>, String> {
    validate_key(&key)?;
    let _guard = lock_vault();
    let vault = load_vault()?;
    Ok(vault.entries.get(&key).cloned())
}

/// 写入（覆盖）一个条目。
#[tauri::command]
pub fn secure_storage_set(key: String, value: String) -> Result<(), String> {
    validate_key(&key)?;
    let _guard = lock_vault();
    let mut vault = load_vault()?;
    vault.entries.insert(key, value);
    vault.version = VAULT_VERSION;
    save_vault(&vault)
}

/// 删除一个条目（不存在也视为成功）。
#[tauri::command]
pub fn secure_storage_remove(key: String) -> Result<(), String> {
    validate_key(&key)?;
    let _guard = lock_vault();
    let mut vault = load_vault()?;
    if vault.entries.remove(&key).is_some() {
        save_vault(&vault)?;
    }
    Ok(())
}

/// 清空整个安全仓库（登出/重置本地数据时使用）。
#[tauri::command]
pub fn secure_storage_clear() -> Result<(), String> {
    let _guard = lock_vault();
    save_vault(&Vault {
        version: VAULT_VERSION,
        entries: BTreeMap::new(),
    })
}

#[cfg(windows)]
mod dpapi {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        size: u32,
        data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            data_in: *const DataBlob,
            description: *const u16,
            entropy: *const DataBlob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            data_out: *mut DataBlob,
        ) -> i32;
        fn CryptUnprotectData(
            data_in: *const DataBlob,
            description: *mut *mut u16,
            entropy: *const DataBlob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(handle: *mut c_void) -> *mut c_void;
    }

    fn blob(bytes: &[u8]) -> DataBlob {
        DataBlob {
            size: bytes.len() as u32,
            data: bytes.as_ptr() as *mut u8,
        }
    }

    unsafe fn take_output(output: DataBlob) -> Vec<u8> {
        if output.data.is_null() || output.size == 0 {
            return Vec::new();
        }
        let bytes = std::slice::from_raw_parts(output.data, output.size as usize).to_vec();
        LocalFree(output.data as *mut c_void);
        bytes
    }

    fn last_error(operation: &str) -> String {
        format!("{operation} 失败：{}", std::io::Error::last_os_error())
    }

    pub fn available() -> bool {
        true
    }

    pub fn protect(plaintext: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        // DPAPI 不接受空 Blob，用固定占位保证仓库永远有内容（JSON 本身也非空）
        let payload = if plaintext.is_empty() {
            b"{}".as_slice()
        } else {
            plaintext
        };
        let input = blob(payload);
        let extra = blob(entropy);
        let mut output = DataBlob {
            size: 0,
            data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &input,
                ptr::null(),
                &extra,
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(last_error("CryptProtectData"));
        }
        Ok(unsafe { take_output(output) })
    }

    pub fn unprotect(ciphertext: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(ciphertext);
        let extra = blob(entropy);
        let mut output = DataBlob {
            size: 0,
            data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                &extra,
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(last_error(
                "CryptUnprotectData（密文可能来自其他用户/机器）",
            ));
        }
        Ok(unsafe { take_output(output) })
    }
}

#[cfg(not(windows))]
mod dpapi {
    pub fn available() -> bool {
        false
    }

    pub fn protect(_plaintext: &[u8], _entropy: &[u8]) -> Result<Vec<u8>, String> {
        Err("当前平台未启用系统级安全存储（前端将退回本地加密仓库）".to_string())
    }

    pub fn unprotect(_ciphertext: &[u8], _entropy: &[u8]) -> Result<Vec<u8>, String> {
        Err("当前平台未启用系统级安全存储（前端将退回本地加密仓库）".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_keys() {
        assert!(validate_key("").is_err());
        assert!(validate_key("bad\nkey").is_err());
        assert!(validate_key(&"k".repeat(MAX_KEY_LEN + 1)).is_err());
        assert!(validate_key("botchat.session.v1").is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_roundtrip() {
        let secret = br#"{"token":"super-secret"}"#;
        let encrypted = dpapi::protect(secret, ENTROPY).expect("加密失败");
        assert_ne!(encrypted.as_slice(), secret);
        let decrypted = dpapi::unprotect(&encrypted, ENTROPY).expect("解密失败");
        assert_eq!(decrypted, secret);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_rejects_wrong_entropy() {
        let encrypted = dpapi::protect(b"payload", ENTROPY).expect("加密失败");
        assert!(dpapi::unprotect(&encrypted, b"other-entropy").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn vault_roundtrip_on_disk() {
        let directory =
            std::env::temp_dir().join(format!("robochat-secure-test-{}", std::process::id()));
        let path = directory.join("vault.bin");
        let _ = fs::remove_dir_all(&directory);

        let mut vault = Vault {
            version: VAULT_VERSION,
            entries: BTreeMap::new(),
        };
        vault.entries.insert(
            "botchat.session.v1".to_string(),
            r#"{"refresh_token":"secret-value"}"#.to_string(),
        );
        save_vault_at(&path, &vault).expect("保存安全仓库失败");

        let raw = fs::read(&path).expect("读取安全仓库失败");
        assert!(
            !String::from_utf8_lossy(&raw).contains("secret-value"),
            "落盘内容不应包含明文"
        );

        let loaded = load_vault_at(&path).expect("加载安全仓库失败");
        assert_eq!(
            loaded.entries.get("botchat.session.v1").map(String::as_str),
            Some(r#"{"refresh_token":"secret-value"}"#)
        );

        fs::remove_dir_all(&directory).ok();
        assert!(load_vault_at(&path)
            .expect("空仓库加载失败")
            .entries
            .is_empty());
    }
}
