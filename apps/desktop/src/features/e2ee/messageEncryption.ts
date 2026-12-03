import type { CipherEnvelopeV2 } from '@botchat/crypto';
import type { MessageOut } from '@botchat/api-client';
import { ApiError } from '@botchat/shared';

import { apiClient } from '../auth/api';
import { getE2eeClient } from './e2eeManager';
import { loadPeerKey, savePeerKey } from './peerKeyCache';

/** 可诊断的 E2EE 发送/解密错误（不含私钥/identity/token 内容）。 */
export class E2eeMessageError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'E2eeMessageError';
    this.code = code;
  }
}

/** 获取 direct 会话中除当前用户外的唯一对方 userId（依据成员，不推断用户名）。 */
export async function getPeerUserId(
  conversationId: string,
  currentUserId: string,
): Promise<string> {
  const members = await apiClient.listMembers(conversationId);
  const others = members.filter(
    (member) => member.principal_type === 'user' && member.principal_id !== currentUserId,
  );
  if (others.length === 0) {
    throw new E2eeMessageError('会话中没有其他成员', 'PEER_NOT_FOUND');
  }
  if (others.length > 1) {
    throw new E2eeMessageError('当前会话不是单聊，无法确定对方', 'NOT_DIRECT');
  }
  const peer = others[0];
  if (peer == null) throw new E2eeMessageError('无法确定对方成员', 'PEER_NOT_FOUND');
  return peer.principal_id;
}

/**
 * 取会话内除自己外的用户成员（未退出）。
 *
 * 群聊会返回多个 ID —— 发送时逐个取公钥，形成多接收者信封（M3-GROUP-C1）。
 */
export async function getConversationRecipientIds(
  conversationId: string,
  currentUserId: string,
): Promise<string[]> {
  const members = await apiClient.listMembers(conversationId);
  return [
    ...new Set(
      members
        .filter((member) => member.principal_type === 'user')
        .filter((member) => member.left_at === null || member.left_at === undefined)
        .map((member) => member.principal_id)
        .filter((userId) => userId !== currentUserId),
    ),
  ];
}

/**
 * 加密明文（解析会话对方 → 取公钥 → 加密），返回可直接入队/发送的 CipherEnvelopeV2。
 * 在线优先实时获取；网络错误时回退使用本地非敏感公钥缓存（无缓存则明确失败）。
 */
export async function encryptMessageForSend(
  plaintext: string,
  conversationId: string,
  currentUserId: string,
): Promise<CipherEnvelopeV2> {
  try {
    const recipients = await resolveRecipients(conversationId, currentUserId);
    return await encryptForRecipients(plaintext, recipients, currentUserId);
  } catch (error) {
    // 非网络错误（401/403/无效公钥/格式错误）不当作断网处理，直接抛给上层。
    if (!(error instanceof ApiError) || error.retryable !== true) throw error;
    // 网络错误：尝试本地缓存
    const cached = loadPeerKey(currentUserId, conversationId);
    if (cached == null) {
      throw new E2eeMessageError('当前离线且无对方公钥缓存，无法加密发送', 'NO_PEER_KEY_CACHE');
    }
    return encryptForPeer(plaintext, cached.peerUserId, currentUserId, cached.publicKeyBundle);
  }
}

/**
 * 拉取会话成员的接收者公钥列表（服务端在线获取）。
 * 单聊时顺带写入离线公钥缓存，供断网发送回退。
 */
export async function resolveRecipients(
  conversationId: string,
  currentUserId: string,
): Promise<{ userId: string; publicKeyBundle: string }[]> {
  const recipientIds = await getConversationRecipientIds(conversationId, currentUserId);
  if (recipientIds.length === 0) {
    throw new E2eeMessageError('会话中没有其他成员', 'PEER_NOT_FOUND');
  }
  const recipients: { userId: string; publicKeyBundle: string }[] = [];
  for (const userId of recipientIds) {
    const publicKey = await apiClient.getPublicKey(userId);
    recipients.push({ userId, publicKeyBundle: publicKey.public_key });
    if (recipientIds.length === 1) {
      // 仅单聊缓存（缓存结构是"每会话一个对方公钥"）
      savePeerKey(currentUserId, conversationId, userId, publicKey.public_key);
    }
  }
  return recipients;
}

/** 用当前算法对一组接收者加密（E2eeClient 会自动把发送者本人也加入接收者）。 */
export async function encryptForRecipients(
  plaintext: string,
  recipients: { userId: string; publicKeyBundle: string }[],
  currentUserId: string,
): Promise<CipherEnvelopeV2> {
  const client = getE2eeClient(currentUserId);
  if (client === null) throw new E2eeMessageError('E2EE 尚未初始化', 'E2EE_NOT_READY');
  return client.encrypt(plaintext, recipients);
}

/** 获取对方公钥并加密明文；传入 publicKeyBundle 时不再发起公钥请求。 */
export async function encryptForPeer(
  plaintext: string,
  peerUserId: string,
  currentUserId: string,
  publicKeyBundle?: string,
): Promise<CipherEnvelopeV2> {
  const client = getE2eeClient(currentUserId);
  if (client === null) throw new E2eeMessageError('E2EE 尚未初始化', 'E2EE_NOT_READY');
  const bundle = publicKeyBundle ?? (await apiClient.getPublicKey(peerUserId)).public_key;
  return client.encrypt(plaintext, [{ userId: peerUserId, publicKeyBundle: bundle }]);
}

export interface SendEncryptedOptions {
  conversationId: string;
  plaintext: string;
  currentUserId: string;
  clientMsgId: string;
}

/** 完整真实发送：获取对方 → 取公钥 → 加密 → 发送，返回服务端 MessageOut。 */
export async function sendEncryptedMessage(
  options: SendEncryptedOptions,
): Promise<MessageOut> {
  const envelope = await encryptMessageForSend(
    options.plaintext,
    options.conversationId,
    options.currentUserId,
  );
  return apiClient.sendMessage(options.conversationId, {
    client_msg_id: options.clientMsgId,
    kind: 'text',
    content: envelope,
  });
}

/** 解密单个密文信封，返回明文；失败抛错（调用方负责降级，绝不展示密文）。 */
export async function decryptMessageContent(
  content: unknown,
  currentUserId: string,
): Promise<string> {
  const client = getE2eeClient(currentUserId);
  if (client === null) throw new E2eeMessageError('E2EE 尚未初始化', 'E2EE_NOT_READY');
  return client.decrypt(content as CipherEnvelopeV2);
}
