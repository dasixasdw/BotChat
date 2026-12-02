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
 * 加密明文（解析会话对方 → 取公钥 → 加密），返回可直接入队/发送的 CipherEnvelopeV2。
 * 在线优先实时获取；网络错误时回退使用本地非敏感公钥缓存（无缓存则明确失败）。
 */
export async function encryptMessageForSend(
  plaintext: string,
  conversationId: string,
  currentUserId: string,
): Promise<CipherEnvelopeV2> {
  try {
    const peerUserId = await getPeerUserId(conversationId, currentUserId);
    const publicKey = await apiClient.getPublicKey(peerUserId);
    const envelope = await encryptForPeer(plaintext, peerUserId, currentUserId, publicKey.public_key);
    savePeerKey(currentUserId, conversationId, peerUserId, publicKey.public_key);
    return envelope;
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
  const peerUserId = await getPeerUserId(options.conversationId, options.currentUserId);
  const envelope = await encryptForPeer(options.plaintext, peerUserId, options.currentUserId);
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
