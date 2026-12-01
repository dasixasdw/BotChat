"""用户资料的对外数据结构（参与 OpenAPI 契约导出）。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class UserOut(BaseModel):
    """当前登录用户 / 成员详情（不包含敏感字段）。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None = None
    bio: str | None = None
    status: str
    created_at: datetime


class UserPublic(BaseModel):
    """其他用户可见的公开信息（后续群聊/好友用，M0 先冻结结构）。"""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    display_name: str
    avatar_url: str | None = None


class UpdateProfileRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=64)
    avatar_url: str | None = Field(default=None, max_length=2048)
    bio: str | None = Field(default=None, max_length=256)


class UpdatePublicKeyRequest(BaseModel):
    """上报本机公钥（用于别人给你发加密消息）。私钥绝不提交到服务端。"""

    public_key: str = Field(min_length=32, max_length=4096, description="base64 编码的公钥")
    algorithm: str = Field(min_length=3, max_length=32, description="如 P-256")


class PublicKeyOut(BaseModel):
    """公开密钥查询结果。"""

    user_id: uuid.UUID
    public_key: str
    algorithm: str
