// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import {
  buildCoalescedBody,
  buildNotificationBody,
  FALLBACK_BODY,
  MAX_PREVIEW_CHARS,
  summarizePlaintext,
} from './content';

describe('summarizePlaintext', () => {
  it('折叠换行与多余空白', () => {
    expect(summarizePlaintext('  今晚 7 点\n开会  ')).toBe('今晚 7 点 开会');
  });

  it('空内容返回 null', () => {
    expect(summarizePlaintext('   \n\t ')).toBeNull();
  });

  it('超长截断并加省略号', () => {
    const text = '一'.repeat(MAX_PREVIEW_CHARS + 30);
    const summary = summarizePlaintext(text);
    expect(summary).not.toBeNull();
    expect(summary?.endsWith('…')).toBe(true);
    expect(summary?.length).toBe(MAX_PREVIEW_CHARS + 1);
  });
});

describe('buildNotificationBody', () => {
  it('群聊带「发送者：」前缀', () => {
    expect(
      buildNotificationBody({ plaintext: '今晚开会', senderName: '张三', isGroup: true }),
    ).toBe('张三：今晚开会');
  });

  it('单聊不加前缀（标题已是对方名字）', () => {
    expect(
      buildNotificationBody({ plaintext: '今晚开会', senderName: '张三', isGroup: false }),
    ).toBe('今晚开会');
  });

  it('群聊发送者名为空时退化为纯摘要', () => {
    expect(
      buildNotificationBody({ plaintext: '今晚开会', senderName: '  ', isGroup: true }),
    ).toBe('今晚开会');
  });

  it('解密失败（plaintext=null）回退通用文案', () => {
    expect(
      buildNotificationBody({ plaintext: null, senderName: '张三', isGroup: true }),
    ).toBe(FALLBACK_BODY);
  });

  it('空消息体也回退通用文案', () => {
    expect(
      buildNotificationBody({ plaintext: '   ', senderName: '张三', isGroup: true }),
    ).toBe(FALLBACK_BODY);
  });

  it('文件消息显示文件名而不是 JSON', () => {
    const payload = JSON.stringify({
      t: 'botchat.file.v1',
      fileId: 'file-1',
      name: '实验报告.pdf',
      size: 1024,
      mime: 'application/pdf',
      k: 'a2V5',
      iv: 'aXY=',
      sha256: 'abc',
    });
    expect(
      buildNotificationBody({ plaintext: payload, senderName: '李四', isGroup: true }),
    ).toBe('李四：[文件] 实验报告.pdf');
  });
});

describe('buildCoalescedBody', () => {
  it('多条时只报数量', () => {
    expect(buildCoalescedBody(3)).toBe('收到 3 条新消息');
  });

  it('单条退回通用文案', () => {
    expect(buildCoalescedBody(1)).toBe(FALLBACK_BODY);
  });
});
