import type { DownloadedFile, FileUploadOut } from '@robochat/api-client';
import { base64ToBytes, bytesToBase64, decryptFile, encryptFile, sha256Hex } from '@robochat/crypto';
import type { ChatFileMeta } from '../chat/messages/types';

import { apiClient } from '../auth/api';

/**
 * 会话内文件传输（M3-FILES-CHAT）客户端链路。
 *
 * 发送：
 * 1. 本地生成一次性 AES-256-GCM 密钥加密文件字节（AAD 绑定文件名）；
 * 2. 上传**密文**（带 conversation_id），服务端只做内容寻址缓存；
 * 3. 把 `file_id` + 文件名/大小/MIME + 文件密钥放进**消息信封的明文 JSON**，
 *    再用 E2EE 按会话成员逐人加密 —— 文件密钥永远不直接经过服务端。
 *
 * 接收：解密信封 → 解析出文件元数据 → 下载密文 → 校验 sha256 → 用文件密钥解密。
 */

export const FILE_PAYLOAD_TAG = 'botchat.file.v1';

export interface ChatFilePayload {
  /** 载荷类型标记（区分普通文本消息）。 */
  t: typeof FILE_PAYLOAD_TAG;
  fileId: string;
  name: string;
  /** 明文字节数（展示用；服务端只知道密文大小）。 */
  size: number;
  mime: string;
  /** base64 文件密钥。 */
  k: string;
  /** base64 GCM IV。 */
  iv: string;
  /** 密文 sha256（下载后校验）。 */
  sha256: string;
}

export interface UploadFileDeps {
  uploadFile: (input: {
    filename: string;
    sha256: string;
    contentType?: string | null;
    data: Uint8Array;
    conversationId?: string;
  }) => Promise<FileUploadOut>;
}

export interface DownloadFileDeps {
  downloadFile: (fileId: string) => Promise<DownloadedFile>;
}

/** 解析解密后的文本：是文件载荷则返回，否则 null。 */
export function parseFilePayload(text: string): ChatFilePayload | null {
  if (!text.startsWith('{')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Record<string, unknown>;
  if (candidate.t !== FILE_PAYLOAD_TAG) return null;
  if (
    typeof candidate.fileId !== 'string' ||
    typeof candidate.name !== 'string' ||
    typeof candidate.k !== 'string' ||
    typeof candidate.iv !== 'string'
  ) {
    return null;
  }
  return {
    t: FILE_PAYLOAD_TAG,
    fileId: candidate.fileId,
    name: candidate.name,
    size: typeof candidate.size === 'number' ? candidate.size : 0,
    mime: typeof candidate.mime === 'string' ? candidate.mime : 'application/octet-stream',
    k: candidate.k,
    iv: candidate.iv,
    sha256: typeof candidate.sha256 === 'string' ? candidate.sha256 : '',
  };
}

/** 载荷 → UI 元数据。 */
export function payloadToMeta(payload: ChatFilePayload): ChatFileMeta {
  return {
    fileId: payload.fileId,
    name: payload.name,
    size: payload.size,
    mime: payload.mime,
    keyB64: payload.k,
    ivB64: payload.iv,
    sha256: payload.sha256,
  };
}

/** 文件 → 加密 → 上传；返回可放进消息信封的载荷（JSON 字符串）。 */
export async function uploadEncryptedFileForChat(
  file: File,
  conversationId: string,
  deps: UploadFileDeps = { uploadFile: (input) => apiClient.uploadFile(input) },
): Promise<{ envelopeText: string; payload: ChatFilePayload; cached: boolean }> {
  const plaintext = new Uint8Array(await file.arrayBuffer());
  const encrypted = await encryptFile(plaintext, { name: file.name });
  const uploaded = await deps.uploadFile({
    filename: file.name,
    sha256: encrypted.sha256,
    contentType: file.type || 'application/octet-stream',
    data: encrypted.ciphertext,
    conversationId,
  });

  const payload: ChatFilePayload = {
    t: FILE_PAYLOAD_TAG,
    fileId: uploaded.file.id,
    name: file.name,
    size: plaintext.length,
    mime: file.type || 'application/octet-stream',
    k: bytesToBase64(encrypted.key),
    iv: bytesToBase64(encrypted.iv),
    sha256: encrypted.sha256,
  };
  return { envelopeText: JSON.stringify(payload), payload, cached: uploaded.cached };
}

/** 下载密文 → 校验 sha256 → 用文件密钥解密，返回明文字节。 */
export async function downloadAndDecryptChatFile(
  meta: ChatFileMeta,
  deps: DownloadFileDeps = { downloadFile: (fileId) => apiClient.downloadFile(fileId) },
): Promise<Uint8Array> {
  const downloaded = await deps.downloadFile(meta.fileId);
  if (downloaded.sha256 !== null && downloaded.sha256.length > 0) {
    const actual = await sha256Hex(downloaded.data);
    if (actual !== downloaded.sha256) {
      throw new Error('文件密文校验失败（可能被篡改）');
    }
  } else if (meta.sha256 !== undefined && meta.sha256 !== null && meta.sha256.length > 0) {
    const actual = await sha256Hex(downloaded.data);
    if (actual !== meta.sha256) {
      throw new Error('文件密文校验失败（可能被篡改）');
    }
  }
  return decryptFile(downloaded.data, base64ToBytes(meta.keyB64), base64ToBytes(meta.ivB64), {
    name: meta.name,
  });
}

/** 把明文字节保存为本地文件（浏览器下载）。 */
export function saveFileBytes(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** 人类可读体积。 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
