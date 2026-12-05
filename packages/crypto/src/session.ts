/**
 * E2EE 端到端会话层：把客户端加密（`E2eeClient`）与传输层（REST API）串起来。
 *
 * 链路：
 *   1. `publishIdentity()`：生成的多算法公钥包 → `PUT /me/public-key`（algorithm=MULTI）
 *   2. `encryptForConversation()`：拉取会话成员 → 逐个 `GET /users/{id}/public-key`
 *      → 用当前算法加密（含自己）→ 得到 v2 信封
 *   3. `sendMessage()`：加密后 POST 到会话消息接口（服务端只存密文）
 *   4. `listDecryptedMessages()` / `decryptEnvelope()`：接收方按信封 `alg` 解密
 *
 * 传输层用最小接口注入（`E2eeTransport`），桌面端可传 `@robochat/api-client` 适配器，
 * 测试里也可以直接传 fetch 实现。
 */

import { parsePublicKeyBundle, type KemIdentity } from './bundle';
import { E2eeClient } from './client';
import type { CipherEnvelopeV2 } from './envelope';

export interface E2eePublicKey {
  user_id: string;
  public_key: string;
  algorithm: string;
}

export interface E2eeMember {
  principal_type: string;
  principal_id: string;
  left_at?: string | null;
}

export interface E2eeMessage {
  id: string;
  seq: number;
  content: CipherEnvelopeV2;
  [key: string]: unknown;
}

export interface E2eeSendPayload {
  client_msg_id?: string | null;
  kind?: 'text';
  content: CipherEnvelopeV2;
  reply_to_message_id?: string | null;
}

export interface E2eePage {
  items: E2eeMessage[];
  [key: string]: unknown;
}

export interface E2eeListParams {
  before_seq?: number;
  after_seq?: number;
  limit?: number;
}

/** 最小传输接口：由 api-client / fetch 实现注入。 */
export interface E2eeTransport {
  updatePublicKey(payload: { public_key: string; algorithm: string }): Promise<unknown>;
  getPublicKey(userId: string): Promise<E2eePublicKey>;
  getConversationMembers(conversationId: string): Promise<E2eeMember[]>;
  sendMessage(conversationId: string, payload: E2eeSendPayload): Promise<E2eeMessage>;
  listMessages(conversationId: string, params?: E2eeListParams): Promise<E2eePage>;
}

export interface E2eeSessionOptions {
  selfId: string;
  transport: E2eeTransport;
  /** 初始算法（默认当前环境全部可用算法，含已注册的 PolarLAC）。 */
  algorithms?: string[];
  /** 恢复已有身份（持久化的公钥包 + 私钥）。 */
  identity?: KemIdentity;
}

export interface DecryptedMessage {
  message: E2eeMessage;
  plaintext: string;
}

export class E2eeSession {
  readonly client: E2eeClient;
  private readonly transportClient: E2eeTransport;

  private constructor(client: E2eeClient, transport: E2eeTransport) {
    this.client = client;
    this.transportClient = transport;
  }

  static async create(options: E2eeSessionOptions): Promise<E2eeSession> {
    const client = await E2eeClient.create({
      selfId: options.selfId,
      algorithms: options.algorithms,
      identity: options.identity,
    });
    return new E2eeSession(client, options.transport);
  }

  get selfId(): string {
    return this.client.selfId;
  }

  get algorithmId(): string {
    return this.client.algorithmId;
  }

  get algorithmLabel(): string {
    return this.client.algorithmLabel;
  }

  get publicKeyBundle(): string {
    return this.client.publicKeyBundle;
  }

  /** 把（多算法）公钥包上报服务端，供别人给你发消息。 */
  async publishIdentity(): Promise<void> {
    await this.transportClient.updatePublicKey({
      public_key: this.client.publicKeyBundle,
      algorithm: this.client.publicKeyAlgorithm,
    });
  }

  /** 切换发送算法；返回算法标签。 */
  setAlgorithm(idOrLabel: string): string {
    return this.client.setAlgorithm(idOrLabel);
  }

  /** 补齐算法密钥并重新上报公钥包（如新增 PolarLAC / ML-KEM-1024）。 */
  async addAlgorithmKey(idOrLabel: string): Promise<boolean> {
    const changed = await this.client.addAlgorithmKey(idOrLabel);
    if (changed) await this.publishIdentity();
    return changed;
  }

  /** 拉取会话成员并构造接收者列表（排除自己；自己由 E2eeClient 自动加入）。 */
  async recipientsForConversation(
    conversationId: string,
  ): Promise<{ userId: string; publicKeyBundle: string }[]> {
    const members = await this.transportClient.getConversationMembers(conversationId);
    const userIds = [
      ...new Set(
        members
          .filter((member) => member.principal_type === 'user')
          .filter((member) => member.left_at === null || member.left_at === undefined)
          .map((member) => member.principal_id)
          .filter((userId) => userId !== this.selfId),
      ),
    ];
    const recipients: { userId: string; publicKeyBundle: string }[] = [];
    for (const userId of userIds) {
      const key = await this.transportClient.getPublicKey(userId);
      const bundle = parsePublicKeyBundle(key.public_key);
      if (bundle[this.client.algorithmId] === undefined) {
        throw new Error(
          `用户 ${userId} 尚未上报 ${this.client.algorithmLabel} 公钥，无法发送；` +
            `请提示对方更新客户端或切换算法`,
        );
      }
      recipients.push({ userId, publicKeyBundle: key.public_key });
    }
    return recipients;
  }

  /** 用当前算法加密一条会话消息。 */
  async encryptForConversation(
    conversationId: string,
    plaintext: string,
  ): Promise<CipherEnvelopeV2> {
    const recipients = await this.recipientsForConversation(conversationId);
    return this.client.encrypt(plaintext, recipients);
  }

  /** 加密并发送；返回服务端消息（含 seq/id）。 */
  async sendMessage(
    conversationId: string,
    plaintext: string,
    options: { clientMsgId?: string; replyToMessageId?: string } = {},
  ): Promise<E2eeMessage> {
    const envelope = await this.encryptForConversation(conversationId, plaintext);
    return this.transportClient.sendMessage(conversationId, {
      client_msg_id: options.clientMsgId ?? null,
      kind: 'text',
      content: envelope,
      reply_to_message_id: options.replyToMessageId ?? null,
    });
  }

  decryptEnvelope(envelope: CipherEnvelopeV2): Promise<string> {
    return this.client.decrypt(envelope);
  }

  /** 拉取历史并逐条解密。 */
  async listDecryptedMessages(
    conversationId: string,
    params: E2eeListParams = {},
  ): Promise<DecryptedMessage[]> {
    const page = await this.transportClient.listMessages(conversationId, params);
    const out: DecryptedMessage[] = [];
    for (const message of page.items) {
      out.push({ message, plaintext: await this.client.decrypt(message.content) });
    }
    return out;
  }

  /** 校验当前算法下是否能给会话所有成员发消息（用于 UI 提前提示）。 */
  async recipientsReady(conversationId: string): Promise<boolean> {
    try {
      await this.recipientsForConversation(conversationId);
      return true;
    } catch {
      return false;
    }
  }

  exportIdentity(): KemIdentity {
    return this.client.exportIdentity();
  }
}
