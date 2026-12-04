import { describe, expect, it } from 'vitest';

import { parseMentions } from './mentionParser';

describe('parseMentions', () => {
  describe('普通消息', () => {
    it('无 @ 无 / 时返回空数组', () => {
      expect(parseMentions('你好，帮我总结一下')).toEqual([]);
    });

    it('空字符串返回空数组', () => {
      expect(parseMentions('')).toEqual([]);
    });

    it('仅空白返回空数组', () => {
      expect(parseMentions('   ')).toEqual([]);
    });
  });

  describe('mention（@）', () => {
    it('识别行首 @bot', () => {
      expect(parseMentions('@bot')).toEqual([{ kind: 'mention', name: 'bot' }]);
    });

    it('识别句中 @bot', () => {
      expect(parseMentions('你好 @bot 请回答')).toEqual([{ kind: 'mention', name: 'bot' }]);
    });

    it('识别中文名（非 ASCII）', () => {
      expect(parseMentions('@会议助手 你好')).toEqual([{ kind: 'mention', name: '会议助手' }]);
    });

    it('识别多个 @mention', () => {
      expect(parseMentions('@bot @other')).toEqual([
        { kind: 'mention', name: 'bot' },
        { kind: 'mention', name: 'other' },
      ]);
    });

    it('去掉 @name 结尾的标点', () => {
      expect(parseMentions('@bot, 你好')).toEqual([{ kind: 'mention', name: 'bot' }]);
      expect(parseMentions('你好 @bot。')).toEqual([{ kind: 'mention', name: 'bot' }]);
    });

    it('不把邮箱样式的 foo@bar 当作提及', () => {
      expect(parseMentions('联系 foo@bar.com')).toEqual([]);
    });

    it('单独的 @ 不产生提及', () => {
      expect(parseMentions('@')).toEqual([]);
    });
  });

  describe('command（/）', () => {
    it('识别 /help', () => {
      expect(parseMentions('/help')).toEqual([{ kind: 'command', name: 'help' }]);
    });

    it('识别带参数的命令并取首个词', () => {
      expect(parseMentions('/help me')).toEqual([{ kind: 'command', name: 'help' }]);
    });

    it('忽略前导空白', () => {
      expect(parseMentions('  /help')).toEqual([{ kind: 'command', name: 'help' }]);
    });

    it('单独的 / 不产生指令', () => {
      expect(parseMentions('/')).toEqual([]);
    });
  });

  describe('混合', () => {
    it('指令与提及并存', () => {
      expect(parseMentions('/echo @bot')).toEqual([
        { kind: 'command', name: 'echo' },
        { kind: 'mention', name: 'bot' },
      ]);
    });

    it('只有行首 / 视为指令，句中 / 不视为指令', () => {
      expect(parseMentions('请用 /help 命令')).toEqual([]);
    });
  });
});
