/* eslint-disable */
/**
 * ⚠️ 自动生成文件，请勿手动修改。
 * 来源：contracts/openapi.json（服务端 Pydantic 模型导出，唯一事实源）
 * 重新生成：pnpm contracts
 */
export interface paths {
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 用户名密码登录 */
        post: operations["login_api_v1_auth_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登出当前会话 */
        post: operations["logout_api_v1_auth_logout_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 刷新访问令牌（轮换 refresh token） */
        post: operations["refresh_api_v1_auth_refresh_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 注册并自动登录 */
        post: operations["register_api_v1_auth_register_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/conversations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 我的会话列表 */
        get: operations["list_conversations_api_v1_conversations_get"];
        put?: never;
        /** 创建会话（单聊已存在则返回原会话） */
        post: operations["create_conversation_api_v1_conversations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/conversations/{conversation_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 会话详情 */
        get: operations["get_conversation_api_v1_conversations__conversation_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 会话偏好 / 标题 */
        patch: operations["update_conversation_api_v1_conversations__conversation_id__patch"];
        trace?: never;
    };
    "/api/v1/conversations/{conversation_id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 成员列表 */
        get: operations["list_members_api_v1_conversations__conversation_id__members_get"];
        put?: never;
        /** 添加成员（owner/admin） */
        post: operations["add_members_api_v1_conversations__conversation_id__members_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/conversations/{conversation_id}/members/{member_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 移除成员（owner/admin 踢人，或本人退出） */
        delete: operations["remove_member_api_v1_conversations__conversation_id__members__member_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/conversations/{conversation_id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 历史分页 / 离线补拉 */
        get: operations["list_messages_api_v1_conversations__conversation_id__messages_get"];
        put?: never;
        /** 发送消息（正文为端到端加密信封） */
        post: operations["send_message_api_v1_conversations__conversation_id__messages_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/conversations/{conversation_id}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 更新已读游标（只前进） */
        post: operations["mark_read_api_v1_conversations__conversation_id__read_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 当前登录用户 */
        get: operations["get_me_api_v1_me_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/public-key": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 上报本机公钥（私钥永不提交） */
        put: operations["update_public_key_api_v1_me_public_key_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/messages/{message_id}/recall": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 撤回消息（清空密文正文，仅发送者在时限内可撤回） */
        post: operations["recall_message_api_v1_messages__message_id__recall_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{user_id}/public-key": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询某用户公钥（发给对方前需要） */
        get: operations["get_public_key_api_v1_users__user_id__public_key_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/healthz": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 存活探针 */
        get: operations["healthz_healthz_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/healthz/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 就绪探针（数据库/Redis） */
        get: operations["readiness_healthz_ready_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** AuthResponse */
        AuthResponse: {
            tokens: components["schemas"]["TokenPair"];
            user: components["schemas"]["UserOut"];
        };
        /** Body_mark_read_api_v1_conversations__conversation_id__read_post */
        Body_mark_read_api_v1_conversations__conversation_id__read_post: {
            /**
             * Seq
             * @description 已读到的 seq
             */
            seq: number;
        };
        /**
         * CipherEnvelope
         * @description 客户端加密信封：服务端只校验结构，不具备解密能力。
         */
        CipherEnvelope: {
            /**
             * Alg
             * @description 加密算法标识
             */
            alg: string;
            /**
             * Body
             * @description 密文正文 {iv, ct}（base64）
             */
            body: {
                [key: string]: string;
            };
            /**
             * Keys
             * @description 按接收者分发的被包装会话密钥 {<用户ID>: {epk, iv, ct}}
             */
            keys: {
                [key: string]: {
                    [key: string]: string;
                };
            };
            /**
             * V
             * @description 信封版本
             * @default 1
             * @constant
             */
            v: 1;
        };
        /**
         * ConversationCreateRequest
         * @description 创建会话。
         *
         *     - `direct`：`member_ids` 为对方用户 ID，长度必须为 1；已存在则复用（幂等）。
         *     - `group`：`member_ids` 为其余成员，`title` 必填。
         */
        ConversationCreateRequest: {
            /**
             * Member Ids
             * @description 其他成员的用户 ID（不含自己）
             */
            member_ids: string[];
            /** Title */
            title?: string | null;
            /**
             * Type
             * @default direct
             * @enum {string}
             */
            type: "direct" | "group" | "bot";
        };
        /** ConversationListOut */
        ConversationListOut: {
            /** Items */
            items: components["schemas"]["ConversationOut"][];
            /** Total */
            total: number;
        };
        /** ConversationMemberAddRequest */
        ConversationMemberAddRequest: {
            /** Member Ids */
            member_ids: string[];
        };
        /**
         * ConversationOut
         * @description 会话详情；`unread` / `pinned` / `muted` / `my_role` 是"当前用户视角"。
         */
        ConversationOut: {
            /** Avatar Url */
            avatar_url?: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Last Message At */
            last_message_at?: string | null;
            /** Last Seq */
            last_seq: number;
            /**
             * Muted
             * @default false
             */
            muted: boolean;
            /**
             * My Role
             * @default member
             */
            my_role: string;
            /** Owner Id */
            owner_id?: string | null;
            /**
             * Pinned
             * @default false
             */
            pinned: boolean;
            /** Title */
            title?: string | null;
            /**
             * Type
             * @enum {string}
             */
            type: "direct" | "group" | "bot";
            /**
             * Unread
             * @default 0
             */
            unread: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * ConversationUpdateRequest
         * @description 会话偏好更新（当前登录用户的成员维度）。
         */
        ConversationUpdateRequest: {
            /**
             * Muted
             * @description 免打扰（true 时服务端不推送）
             */
            muted?: boolean | null;
            /**
             * Pinned
             * @description 置顶
             */
            pinned?: boolean | null;
            /** Title */
            title?: string | null;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /** LoginRequest */
        LoginRequest: {
            /** Password */
            password: string;
            /** Username */
            username: string;
        };
        /** MemberOut */
        MemberOut: {
            /**
             * Joined At
             * Format: date-time
             */
            joined_at: string;
            /** Last Read Seq */
            last_read_seq: number;
            /** Left At */
            left_at?: string | null;
            /** Muted Until */
            muted_until?: string | null;
            /** Pinned At */
            pinned_at?: string | null;
            /**
             * Principal Id
             * Format: uuid
             */
            principal_id: string;
            /** Principal Type */
            principal_type: string;
            /** Role */
            role: string;
        };
        /** MessageOut */
        MessageOut: {
            /** Client Msg Id */
            client_msg_id?: string | null;
            /**
             * Content
             * @description 加密信封；撤回后为空对象
             */
            content: {
                [key: string]: unknown;
            };
            /**
             * Conversation Id
             * Format: uuid
             */
            conversation_id: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Deleted At */
            deleted_at?: string | null;
            /** Edited At */
            edited_at?: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Kind */
            kind: string;
            /** Reply To Message Id */
            reply_to_message_id?: string | null;
            /**
             * Sender Id
             * Format: uuid
             */
            sender_id: string;
            /** Sender Type */
            sender_type: string;
            /** Seq */
            seq: number;
            /** Status */
            status: string;
        };
        /**
         * MessagePageOut
         * @description 历史分页 / 离线补拉结果。
         *
         *     - 传 `before_seq`：更早的消息（倒序取、返回升序）
         *     - 传 `after_seq`：更新的消息（升序，离线补拉用）
         */
        MessagePageOut: {
            /** Has More */
            has_more: boolean;
            /** Items */
            items: components["schemas"]["MessageOut"][];
            /**
             * Latest Seq
             * @description 会话当前最大 seq，客户端据此判断是否落后
             */
            latest_seq: number;
            /**
             * Next Before Seq
             * @description 继续往前翻页时应传的 before_seq
             */
            next_before_seq?: number | null;
        };
        /**
         * MessageSendRequest
         * @description 发送消息（明文在客户端加密，服务端只见信封）。
         */
        MessageSendRequest: {
            /**
             * Client Msg Id
             * @description 客户端幂等 ID；重复发送只入库一次
             */
            client_msg_id?: string | null;
            /** @description 端到端加密信封 */
            content: components["schemas"]["CipherEnvelope"];
            /**
             * Kind
             * @default text
             * @enum {string}
             */
            kind: "text" | "system";
            /**
             * Reply To Message Id
             * @description 引用回复的消息 ID
             */
            reply_to_message_id?: string | null;
        };
        /**
         * PublicKeyOut
         * @description 公开密钥查询结果。
         */
        PublicKeyOut: {
            /** Algorithm */
            algorithm: string;
            /** Public Key */
            public_key: string;
            /**
             * User Id
             * Format: uuid
             */
            user_id: string;
        };
        /** ReadStateOut */
        ReadStateOut: {
            /**
             * Conversation Id
             * Format: uuid
             */
            conversation_id: string;
            /** Last Read Seq */
            last_read_seq: number;
            /** Unread */
            unread: number;
        };
        /** RefreshRequest */
        RefreshRequest: {
            /** Refresh Token */
            refresh_token: string;
        };
        /** RegisterRequest */
        RegisterRequest: {
            /** Display Name */
            display_name?: string | null;
            /** Password */
            password: string;
            /**
             * Username
             * @description 登录名：3-32 位小写字母/数字/下划线
             */
            username: string;
        };
        /** TokenPair */
        TokenPair: {
            /** Access Token */
            access_token: string;
            /**
             * Expires In
             * @description access token 有效期（秒）
             */
            expires_in: number;
            /** Refresh Token */
            refresh_token: string;
            /**
             * Token Type
             * @default bearer
             */
            token_type: string;
        };
        /**
         * UpdatePublicKeyRequest
         * @description 上报本机公钥（用于别人给你发加密消息）。私钥绝不提交到服务端。
         */
        UpdatePublicKeyRequest: {
            /**
             * Algorithm
             * @description 如 P-256
             */
            algorithm: string;
            /**
             * Public Key
             * @description base64 编码的公钥
             */
            public_key: string;
        };
        /**
         * UserOut
         * @description 当前登录用户 / 成员详情（不包含敏感字段）。
         */
        UserOut: {
            /** Avatar Url */
            avatar_url?: string | null;
            /** Bio */
            bio?: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Display Name */
            display_name: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Status */
            status: string;
            /** Username */
            username: string;
        };
        /** ValidationError */
        ValidationError: {
            /** Context */
            ctx?: Record<string, never>;
            /** Input */
            input?: unknown;
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    login_api_v1_auth_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    logout_api_v1_auth_logout_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    refresh_api_v1_auth_refresh_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefreshRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TokenPair"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    register_api_v1_auth_register_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_conversations_api_v1_conversations_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConversationListOut"];
                };
            };
        };
    };
    create_conversation_api_v1_conversations_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConversationCreateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConversationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_conversation_api_v1_conversations__conversation_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConversationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_conversation_api_v1_conversations__conversation_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConversationUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConversationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_members_api_v1_conversations__conversation_id__members_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberOut"][];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    add_members_api_v1_conversations__conversation_id__members_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConversationMemberAddRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConversationOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_member_api_v1_conversations__conversation_id__members__member_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
                /** @description 被移除的用户 ID */
                member_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_messages_api_v1_conversations__conversation_id__messages_get: {
        parameters: {
            query?: {
                /** @description 取更早的消息（不含） */
                before_seq?: number | null;
                /** @description 取更新的消息（离线补拉） */
                after_seq?: number | null;
                limit?: number;
            };
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MessagePageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    send_message_api_v1_conversations__conversation_id__messages_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MessageSendRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MessageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mark_read_api_v1_conversations__conversation_id__read_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 会话 ID */
                conversation_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Body_mark_read_api_v1_conversations__conversation_id__read_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadStateOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_me_api_v1_me_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserOut"];
                };
            };
        };
    };
    update_public_key_api_v1_me_public_key_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePublicKeyRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicKeyOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    recall_message_api_v1_messages__message_id__recall_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 消息 ID */
                message_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MessageOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_public_key_api_v1_users__user_id__public_key_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 目标用户 ID */
                user_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicKeyOut"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    healthz_healthz_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    readiness_healthz_ready_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
}
