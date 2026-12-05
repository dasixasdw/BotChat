/**
 * 文件分享地址的编解码（M3-FILES）。
 *
 * 格式（密钥放在 URL 片段里，浏览器不会把 `#` 之后的内容发给服务端）：
 *
 *     robochat://file/<fileId>?s=<shareToken>#k=<b64url-key>&i=<b64url-iv>&n=<name>&t=<mime>
 *
 * 也接受 HTTP 下载地址（`https://host/api/v1/files/<fileId>?s=...#k=...`），
 * 便于把服务端地址直接当分享链接用。
 */

import { base64UrlToBytes, bytesToBase64Url } from '@robochat/crypto/bytes';

export interface FileAddress {
  fileId: string;
  shareToken: string | null;
  /** 32 字节 AES-256-GCM 文件密钥（只存在于片段 / 本地密钥环）。 */
  key: Uint8Array;
  /** 12 字节 GCM IV。 */
  iv: Uint8Array;
  name: string;
  contentType: string | null;
}

export interface FileAddressInput {
  fileId: string;
  shareToken: string;
  key: Uint8Array;
  iv: Uint8Array;
  name: string;
  contentType?: string | null;
}

const FILE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_BYTES = 32;
const IV_BYTES = 12;

/** 由上传结果与文件密钥拼出分享地址。 */
export function buildFileAddress(input: FileAddressInput): string {
  const fragment = new URLSearchParams({
    k: bytesToBase64Url(input.key),
    i: bytesToBase64Url(input.iv),
    n: input.name,
  });
  if (input.contentType) fragment.set('t', input.contentType);
  return `robochat://file/${input.fileId}?s=${encodeURIComponent(input.shareToken)}#${fragment.toString()}`;
}

function extractFileId(url: URL): string | null {
  const segments = url.pathname.split('/').filter(Boolean);
  if (url.protocol === 'robochat:') {
    return segments[0] ?? null;
  }
  const filesIndex = segments.indexOf('files');
  if (filesIndex < 0) return null;
  return segments[filesIndex + 1] ?? null;
}

/** 解析分享地址；失败时抛出带中文提示的 Error（UI 直接展示）。 */
export function parseFileAddress(raw: string): FileAddress {
  const trimmed = raw.trim();
  if (trimmed.length === 0) throw new Error('请先粘贴文件地址');

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('地址格式不正确（应形如 robochat://file/…）');
  }

  const fileId = extractFileId(url);
  if (fileId === null || !FILE_ID_PATTERN.test(fileId)) {
    throw new Error('地址里没有有效的文件 ID');
  }

  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const encodedKey = fragment.get('k');
  const encodedIv = fragment.get('i');
  const name = fragment.get('n')?.trim() ?? '';

  if (encodedKey === null || encodedIv === null) {
    throw new Error('地址缺少解密密钥（链接可能被截断或只复制了前半段）');
  }
  if (name.length === 0) throw new Error('地址缺少文件名，无法校验解密结果');

  const key = base64UrlToBytes(encodedKey);
  const iv = base64UrlToBytes(encodedIv);
  if (key.length !== KEY_BYTES) throw new Error('地址里的文件密钥长度不正确');
  if (iv.length !== IV_BYTES) throw new Error('地址里的 IV 长度不正确');

  return {
    fileId,
    shareToken: url.searchParams.get('s'),
    key,
    iv,
    name,
    contentType: fragment.get('t'),
  };
}

/** 是否为可解析的文件地址（用于输入框即时提示）。 */
export function isFileAddress(raw: string): boolean {
  try {
    parseFileAddress(raw);
    return true;
  } catch {
    return false;
  }
}
