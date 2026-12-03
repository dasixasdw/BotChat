import type { MessageLike } from './sortDedupe';

/** 客户端发送状态（与服务端 `content.status` 生命周期字段无关）。 */
export type MessageSendState = 'sending' | 'sent' | 'failed';

/** 解密状态：仅同步消息有；本地发送消息（明文）不参与。 */
export type MessageDecryptState = 'pending' | 'decrypted' | 'failed';

/**
 * 聊天消息的 UI 视图模型（M1-UI 专用）。
 *
 * 与服务端 `MessageOut` 的区别：
 * - `content` 是**明文正文**（服务端存储的是 E2EE 密文信封，解密后的文本才放到这里）；
 * - `send_state` 是客户端乐观发送状态，服务端没有该字段（服务端 `status` 表示
 *   `active / recalled / edited` 等内容生命周期）。
 *
 * 继承 `MessageLike`（`id` / `client_msg_id` / `seq`），因此可直接传入
 * `sortBySeq` / `dedupeByIdAndClientMsgId`。
 */
/** 文件消息的元数据（从解密后的信封内 JSON 解析）。 */
export interface ChatFileMeta {
  fileId: string;
  name: string;
  size: number;
  mime: string;
  /** base64 编码的一次性文件密钥（只存在于客户端与加密信封内）。 */
  keyB64: string;
  /** base64 编码的 GCM IV。 */
  ivB64: string;
  /** 密文 sha256（可选，下载后校验）。 */
  sha256?: string | null;
}

export interface ChatMessage extends MessageLike {
  /** 消息类别：文本 / 文件（system 为服务端系统消息）。 */
  kind?: 'text' | 'file' | 'system';
  /** 文件消息元数据（kind=file 时存在）。 */
  file?: ChatFileMeta | null;
  content: string;
  sender_id: string;
  send_state: MessageSendState;
  created_at: string;
  /** 原始密文信封（待解密消息存在；解密完成后仍保留，兼容旧缓存可选字段）。 */
  ciphertext?: unknown;
  /** 解密状态（可选，仅同步消息有；本地发送消息无此字段）。 */
  decrypt_state?: MessageDecryptState;
}
