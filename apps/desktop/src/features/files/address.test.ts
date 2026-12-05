import { bytesToBase64Url } from '@robochat/crypto/bytes';
import { describe, expect, it } from 'vitest';

import { buildFileAddress, isFileAddress, parseFileAddress } from './address';

const FILE_ID = '1f0f8f2e-0d4b-4b2c-9d1e-2c3a4b5c6d7e';
const SHARE = 'share-token_example-123';

const KEY = new Uint8Array(32).map((_, index) => (index * 7) % 256);
const IV = new Uint8Array(12).map((_, index) => index);

describe('文件分享地址', () => {
  it('构建后可完整解析回来（含中文文件名）', () => {
    const address = buildFileAddress({
      fileId: FILE_ID,
      shareToken: SHARE,
      key: KEY,
      iv: IV,
      name: '季度 报告.pdf',
      contentType: 'application/pdf',
    });

    expect(address.startsWith(`robochat://file/${FILE_ID}?s=${SHARE}#`)).toBe(true);
    // 密钥只出现在片段里（`#` 之后不会发送到服务端）
    expect(address.indexOf('#')).toBeLessThan(address.indexOf('k='));

    const parsed = parseFileAddress(address);
    expect(parsed.fileId).toBe(FILE_ID);
    expect(parsed.shareToken).toBe(SHARE);
    expect(parsed.name).toBe('季度 报告.pdf');
    expect(parsed.contentType).toBe('application/pdf');
    expect(Array.from(parsed.key)).toEqual(Array.from(KEY));
    expect(Array.from(parsed.iv)).toEqual(Array.from(IV));
  });

  it('接受服务端 HTTP 下载地址', () => {
    const fragment = new URLSearchParams({
      k: bytesToBase64Url(KEY),
      i: bytesToBase64Url(IV),
      n: 'a.txt',
    });
    const parsed = parseFileAddress(
      `http://127.0.0.1:8000/api/v1/files/${FILE_ID}?s=${SHARE}#${fragment.toString()}`,
    );
    expect(parsed.fileId).toBe(FILE_ID);
    expect(parsed.name).toBe('a.txt');
  });

  it('缺少密钥片段 / 文件名 / 合法 ID 时给出明确错误', () => {
    expect(() => parseFileAddress('')).toThrow('请先粘贴文件地址');
    expect(() => parseFileAddress('随便一段文字')).toThrow('地址格式不正确');
    expect(() => parseFileAddress(`robochat://file/${FILE_ID}?s=${SHARE}`)).toThrow('缺少解密密钥');
    expect(() =>
      parseFileAddress(
        `robochat://file/not-a-uuid?x=1#k=${bytesToBase64Url(KEY)}&i=${bytesToBase64Url(IV)}&n=a`,
      ),
    ).toThrow('文件 ID');
    expect(() =>
      parseFileAddress(
        `robochat://file/${FILE_ID}#k=${bytesToBase64Url(KEY)}&i=${bytesToBase64Url(IV)}`,
      ),
    ).toThrow('缺少文件名');
  });

  it('isFileAddress 用于输入框即时校验', () => {
    const good = buildFileAddress({
      fileId: FILE_ID,
      shareToken: SHARE,
      key: KEY,
      iv: IV,
      name: 'a',
    });
    expect(isFileAddress(good)).toBe(true);
    expect(isFileAddress('robochat://file/abc')).toBe(false);
  });
});
