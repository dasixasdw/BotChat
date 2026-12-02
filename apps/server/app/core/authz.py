"""会话内授权（权限矩阵）—— 全系统唯一的权限裁决点。

为什么放在 core
---------------
1. 权限判断需要被 conversations / messages / realtime **共用**，放进任一业务模块
   都会造成反向依赖；core 不依赖 modules（架构守卫测试保证）。
2. **单一裁决点**：service 调用 `require()`，router 不写 if，避免权限散落。
3. **默认拒绝**（fail-closed）：矩阵里没有的动作一律禁止。

授权模型
--------
本系统没有全局管理员，权限来自 `conversation_members.role`，即"你在哪个会话里
是什么角色"。角色定义见 docs/data-model.md §3.5。
"""

from __future__ import annotations

from typing import Final, Literal

from app.core.errors import ForbiddenError

Role = Literal["owner", "admin", "member", "bot"]

Action = Literal[
    "conversation.read",
    "conversation.update",
    "conversation.member_add",
    "conversation.member_remove",
    "message.send",
    "message.read",
    "message.recall",
    "member.mute",
    "member.pin",
    "member.role_change",
]

#: 角色 → 允许的动作
PERMISSIONS: Final[dict[str, frozenset[str]]] = {
    "owner": frozenset(
        {
            "conversation.read",
            "conversation.update",
            "conversation.member_add",
            "conversation.member_remove",
            "message.send",
            "message.read",
            "message.recall",
            "member.mute",
            "member.pin",
            "member.role_change",
        }
    ),
    "admin": frozenset(
        {
            "conversation.read",
            "conversation.update",
            "conversation.member_add",
            "conversation.member_remove",
            "message.send",
            "message.read",
            "message.recall",
            "member.mute",
            "member.pin",
        }
    ),
    "member": frozenset(
        {
            "conversation.read",
            "message.send",
            "message.read",
            "message.recall",
            "member.pin",
            "member.mute",
        }
    ),
    #: Bot 只能读与发；不能改会话、不能撤回
    "bot": frozenset({"conversation.read", "message.send", "message.read"}),
}

#: 创建/加人时可赋予的角色
ASSIGNABLE_ROLES: Final[frozenset[str]] = frozenset({"admin", "member", "bot"})


def permissions_of(role: str) -> frozenset[str]:
    """未知角色按最小权限处理（空集）。"""
    return PERMISSIONS.get(role, frozenset())


def can(role: str, action: str) -> bool:
    return action in permissions_of(role)


def require(role: str, action: str, *, message: str | None = None) -> None:
    """无权限则抛 403（由全局异常处理器转成统一错误体）。"""
    if not can(role, action):
        raise ForbiddenError(message or f"当前角色（{role}）无权执行：{action}")


__all__ = [
    "ASSIGNABLE_ROLES",
    "PERMISSIONS",
    "Action",
    "Role",
    "can",
    "permissions_of",
    "require",
]
