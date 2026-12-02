/**
 * 消息序列处理纯函数：排序、去重、缺口检测（M1-UI-2A）。
 *
 * 设计说明：
 * - 只依赖消息的 `seq` / `id` / `client_msg_id` 三个字段。通过 `MessageLike`
 *   结构约束同时兼容 REST `MessageOut` 与 WS `MessageObject`（两者都具备这三个
 *   字段，且 `id`/`seq` 必填、`client_msg_id` 可选），避免耦合到某一种表示，
 *   也不重复定义完整消息结构。
 * - 均为纯函数：不修改入参数组，返回新数组。
 * - 内容加解密（E2EE）、真实收发不在此层处理。
 */

export interface MessageLike {
  /** 服务端消息 id（本地待发送消息尚未获得 id） */
  id?: string | null;
  /** 客户端幂等 id（服务端消息 / 系统消息可能没有） */
  client_msg_id?: string | null;
  /** 会话内序号（本地待发送消息尚未获得 seq） */
  seq?: number | null;
}

/**
 * 判断 seq 是否为合法的非负整数。
 * 缺失（null/undefined）与非法（NaN、负数、非整数、Infinity）均视为无效。
 */
export function isValidSeq(seq: number | null | undefined): seq is number {
  return typeof seq === 'number' && Number.isInteger(seq) && seq >= 0;
}

/**
 * 按 seq 升序排序（稳定）。
 *
 * 约定：
 * - 合法 seq 的消息按 seq 升序；
 * - 缺失/非法 seq 的消息排在最末，并保持其原相对顺序；
 * - 相同 seq 之间保持稳定（不改变原相对顺序）。
 *
 * 说明：把「无 seq」的消息排在最末，对应聊天界面「本地待发送消息显示在底部」
 * 的常规约定；若上层需要不同策略，可先预处理再调用本函数。
 */
export function sortBySeq<T extends MessageLike>(messages: readonly T[]): T[] {
  return [...messages].sort((a, b) => {
    const as = isValidSeq(a.seq) ? a.seq : null;
    const bs = isValidSeq(b.seq) ? b.seq : null;
    if (as !== null && bs !== null) return as - bs;
    if (as !== null) return -1; // 有 seq 的在前
    if (bs !== null) return 1; // 无 seq 的在后
    return 0; // 都无 seq：保持稳定
  });
}

/** 消息「身份完整度」评分，用于去重时决定保留哪一条。 */
function rankMessage<T extends MessageLike>(message: T): number {
  let score = 0;
  if (message.id) score += 2; // 服务端 id 是最强标识
  if (message.client_msg_id) score += 1;
  if (isValidSeq(message.seq)) score += 1;
  return score;
}

/**
 * 按 `id` / `client_msg_id` 去重。
 *
 * 去重策略：
 * - `id` 与 `client_msg_id` 是**两个独立命名空间**，绝不交叉比较，避免
 *   `id === "abc"` 与 `client_msg_id === "abc"` 被误判为同一条消息。
 * - 命中任一标识即视为同一条消息，保留「信息更完整」（rank 更高）的一条：
 *   优先有 id，其次有 client_msg_id，再次有合法 seq。因此本地待发送消息
 *   （仅 client_msg_id）与服务端确认消息（id + client_msg_id + seq）会合并为
 *   服务端那条，避免重复显示。
 * - 数据损坏场景（某消息的 id 命中条目 A、client_msg_id 命中不同条目 B）：
 *   以 id 命中优先，不做跨条目合并，保留可追踪的服务端标识。
 * - 仅合并「身份」，不合并 content/status 等其它字段——本层不感知这些字段，
 *   且密文/明文内容的调和属于上层（E2EE）职责。
 */
export function dedupeByIdAndClientMsgId<T extends MessageLike>(messages: readonly T[]): T[] {
  const result: T[] = [];
  const byId = new Map<string, number>();
  const byClientMsgId = new Map<string, number>();

  for (const message of messages) {
    let index: number | undefined;
    if (message.id) index = byId.get(message.id);
    if (index === undefined && message.client_msg_id) {
      index = byClientMsgId.get(message.client_msg_id);
    }

    if (index === undefined) {
      const nextIndex = result.length;
      result.push(message);
      if (message.id) byId.set(message.id, nextIndex);
      if (message.client_msg_id) byClientMsgId.set(message.client_msg_id, nextIndex);
      continue;
    }

    const existing = result[index];
    if (existing === undefined) {
      // 防御性分支：index 来自 Map，理论上总是指向有效元素，此处仅为满足严格索引类型
      continue;
    }
    if (rankMessage(message) > rankMessage(existing)) {
      result[index] = message;
      // 新消息补上了之前缺失的身份标识，需要登记，便于后续消息继续命中
      if (!existing.id && message.id) byId.set(message.id, index);
      if (!existing.client_msg_id && message.client_msg_id) {
        byClientMsgId.set(message.client_msg_id, index);
      }
    }
  }

  return result;
}

export interface GapResult {
  /** [minSeq, maxSeq] 区间内是否存在缺失的 seq */
  hasGap: boolean;
  /** 缺失的 seq（升序、去重） */
  missingSeqs: number[];
  /** 输入中的最小合法 seq；无合法 seq 时为 null */
  minSeq: number | null;
  /** 输入中的最大合法 seq；无合法 seq 时为 null */
  maxSeq: number | null;
}

/**
 * 检测 seq 缺口。
 *
 * 约定：
 * - 忽略非法 seq（null/undefined/NaN/负数/非整数/Infinity）；
 * - 重复 seq 去重后参与判断；
 * - 与输入顺序无关（无序输入也能得到正确结果）；
 * - 只检测 [minSeq, maxSeq] 区间的内部缺口，不判断是否从 1 开始、也不判断
 *   maxSeq 之后是否还有更新消息（后者属分页 / 同步游标范畴）。
 *
 * 示例：输入 [1, 2, 3, 5, 6] → hasGap=true，missingSeqs=[4]。
 */
export function detectGap(seqs: readonly (number | null | undefined)[]): GapResult {
  const validSeqs = new Set<number>();
  for (const seq of seqs) {
    if (isValidSeq(seq)) validSeqs.add(seq);
  }

  if (validSeqs.size === 0) {
    return { hasGap: false, missingSeqs: [], minSeq: null, maxSeq: null };
  }

  let minSeq = Number.POSITIVE_INFINITY;
  let maxSeq = Number.NEGATIVE_INFINITY;
  for (const seq of validSeqs) {
    if (seq < minSeq) minSeq = seq;
    if (seq > maxSeq) maxSeq = seq;
  }

  const missingSeqs: number[] = [];
  for (let seq = minSeq + 1; seq < maxSeq; seq += 1) {
    if (!validSeqs.has(seq)) missingSeqs.push(seq);
  }

  return { hasGap: missingSeqs.length > 0, missingSeqs, minSeq, maxSeq };
}
