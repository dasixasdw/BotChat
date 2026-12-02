import { describe, expect, it } from 'vitest';

import {
  dedupeByIdAndClientMsgId,
  detectGap,
  isValidSeq,
  sortBySeq,
  type MessageLike,
} from './sortDedupe';

/** 构造一条最小消息；缺省 id / client_msg_id / seq 均为缺失。 */
function m(partial: Partial<MessageLike> = {}): MessageLike {
  return { id: undefined, client_msg_id: undefined, seq: undefined, ...partial };
}

describe('isValidSeq', () => {
  it('接受非负整数', () => {
    expect(isValidSeq(0)).toBe(true);
    expect(isValidSeq(1)).toBe(true);
    expect(isValidSeq(1000)).toBe(true);
  });

  it('拒绝非法或缺失 seq', () => {
    expect(isValidSeq(undefined)).toBe(false);
    expect(isValidSeq(null)).toBe(false);
    expect(isValidSeq(-1)).toBe(false);
    expect(isValidSeq(1.5)).toBe(false);
    expect(isValidSeq(Number.NaN)).toBe(false);
    expect(isValidSeq(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('sortBySeq', () => {
  it('空数组返回空数组', () => {
    expect(sortBySeq([])).toEqual([]);
  });

  it('单条消息原样返回', () => {
    const single = m({ id: 'a', seq: 1 });
    expect(sortBySeq([single])).toEqual([single]);
  });

  it('已有序消息保持顺序', () => {
    const result = sortBySeq([m({ id: 'a', seq: 1 }), m({ id: 'b', seq: 2 }), m({ id: 'c', seq: 3 })]);
    expect(result.map((x) => x.seq)).toEqual([1, 2, 3]);
  });

  it('无序消息按 seq 升序', () => {
    const result = sortBySeq([
      m({ id: 'c', seq: 3 }),
      m({ id: 'a', seq: 1 }),
      m({ id: 'b', seq: 2 }),
    ]);
    expect(result.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('相同 seq 保持稳定顺序', () => {
    const result = sortBySeq([
      m({ id: 'a', seq: 1 }),
      m({ id: 'b', seq: 1 }),
      m({ id: 'c', seq: 1 }),
    ]);
    expect(result.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('不修改原数组', () => {
    const input = [m({ id: 'b', seq: 2 }), m({ id: 'a', seq: 1 })];
    sortBySeq(input);
    expect(input.map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('缺失/非法 seq 的消息排到最后并保持原相对顺序', () => {
    const result = sortBySeq([
      m({ id: 'no-seq', seq: undefined }),
      m({ id: 'seq2', seq: 2 }),
      m({ id: 'seq1', seq: 1 }),
      m({ id: 'nan', seq: Number.NaN }),
    ]);
    expect(result.map((x) => x.id)).toEqual(['seq1', 'seq2', 'no-seq', 'nan']);
  });
});

describe('dedupeByIdAndClientMsgId', () => {
  it('无重复消息时全部保留', () => {
    const result = dedupeByIdAndClientMsgId([
      m({ id: 'a', seq: 1 }),
      m({ id: 'b', seq: 2 }),
    ]);
    expect(result).toHaveLength(2);
  });

  it('相同 id 去重，保留更完整的一条', () => {
    const result = dedupeByIdAndClientMsgId([
      m({ id: 'a', seq: 1 }),
      m({ id: 'a', seq: 1, client_msg_id: 'c1' }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]?.client_msg_id).toBe('c1');
  });

  it('相同 client_msg_id 去重', () => {
    const result = dedupeByIdAndClientMsgId([
      m({ client_msg_id: 'c1', seq: 1 }),
      m({ client_msg_id: 'c1', seq: 2 }),
    ]);
    expect(result).toHaveLength(1);
  });

  it('本地待发送消息与服务端确认消息合并为服务端那条', () => {
    const local = m({ client_msg_id: 'c1' }); // 本地：仅 client_msg_id
    const server = m({ id: 'm1', client_msg_id: 'c1', seq: 5 }); // 服务端：id + client_msg_id + seq
    const result = dedupeByIdAndClientMsgId([local, server]);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('m1');
    expect(result[0]?.seq).toBe(5);
    expect(result[0]?.client_msg_id).toBe('c1');
  });

  it('id 与 client_msg_id 是不同命名空间，不交叉合并', () => {
    const a = m({ id: 'abc', seq: 1 }); // 只有 id
    const b = m({ client_msg_id: 'abc' }); // 只有 client_msg_id，值恰好等于 a 的 id
    const result = dedupeByIdAndClientMsgId([a, b]);
    expect(result).toHaveLength(2);
  });

  it('缺少可用去重标识的消息全部保留', () => {
    const result = dedupeByIdAndClientMsgId([m({ seq: 1 }), m({ seq: 2 })]);
    expect(result).toHaveLength(2);
  });

  it('不修改原数组', () => {
    const input = [m({ id: 'a', seq: 1 }), m({ id: 'a', seq: 2 })];
    dedupeByIdAndClientMsgId(input);
    expect(input).toHaveLength(2);
    expect(input[0]?.seq).toBe(1);
  });
});

describe('detectGap', () => {
  it('空数组无缺口', () => {
    expect(detectGap([])).toEqual({ hasGap: false, missingSeqs: [], minSeq: null, maxSeq: null });
  });

  it('单个 seq 无缺口', () => {
    expect(detectGap([5])).toEqual({ hasGap: false, missingSeqs: [], minSeq: 5, maxSeq: 5 });
  });

  it('连续序列无缺口', () => {
    expect(detectGap([1, 2, 3, 4])).toEqual({ hasGap: false, missingSeqs: [], minSeq: 1, maxSeq: 4 });
  });

  it('中间缺失一个 seq', () => {
    expect(detectGap([1, 2, 3, 5, 6])).toEqual({
      hasGap: true,
      missingSeqs: [4],
      minSeq: 1,
      maxSeq: 6,
    });
  });

  it('缺失多个 seq', () => {
    expect(detectGap([1, 2, 5, 6, 9])).toEqual({
      hasGap: true,
      missingSeqs: [3, 4, 7, 8],
      minSeq: 1,
      maxSeq: 9,
    });
  });

  it('无序输入也能得到正确结果', () => {
    expect(detectGap([6, 1, 3, 2, 5])).toEqual({
      hasGap: true,
      missingSeqs: [4],
      minSeq: 1,
      maxSeq: 6,
    });
  });

  it('重复 seq 去重后不产生假缺口', () => {
    expect(detectGap([1, 2, 2, 3, 3])).toEqual({
      hasGap: false,
      missingSeqs: [],
      minSeq: 1,
      maxSeq: 3,
    });
  });

  it('非法 seq 被忽略', () => {
    expect(detectGap([1, 2, Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, 3])).toEqual({
      hasGap: false,
      missingSeqs: [],
      minSeq: 1,
      maxSeq: 3,
    });
  });
});
