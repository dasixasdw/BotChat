"""M3-OPS-2：审计日志写入（登录/注册/成员变更/撤回）。"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.core.db import get_sessionmaker
from app.modules.audit.models import AuditLog

API = "/api/v1"


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    username = f"{username}{uuid.uuid4().hex[:6]}"
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


async def _audit_rows() -> list[AuditLog]:
    async with get_sessionmaker()() as session:
        return list(
            (await session.execute(select(AuditLog).order_by(AuditLog.occurred_at))).scalars()
        )


@pytest.mark.integration
async def test_register_and_login_are_audited(client: AsyncClient) -> None:
    user = await _register(client, "alice")
    await client.post(
        f"{API}/auth/login",
        json={"username": user["user"]["username"], "password": "password123"},
    )

    rows = await _audit_rows()
    actions = [row.action for row in rows]
    assert "auth.register" in actions
    assert "auth.login" in actions

    register_row = next(row for row in rows if row.action == "auth.register")
    assert register_row.actor_id == uuid.UUID(user["user"]["id"])
    assert register_row.target_type == "user"
    assert register_row.request_id is not None, "应带上请求上下文里的 request_id"


@pytest.mark.integration
async def test_member_removal_and_role_change_are_audited(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    created = await client.post(
        f"{API}/conversations",
        json={
            "type": "group",
            "title": "审计群",
            "member_ids": [bob["user"]["id"], carol["user"]["id"]],
        },
        headers=alice["headers"],
    )
    conversation_id = created.json()["id"]

    promoted = await client.patch(
        f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
        json={"role": "admin"},
        headers=alice["headers"],
    )
    assert promoted.status_code == 200, promoted.text

    removed = await client.delete(
        f"{API}/conversations/{conversation_id}/members/{carol['user']['id']}",
        headers=alice["headers"],
    )
    assert removed.status_code == 204

    rows = await _audit_rows()
    role_row = next(row for row in rows if row.action == "conversation.member.role_changed")
    assert role_row.actor_id == uuid.UUID(alice["user"]["id"])
    assert role_row.target_id == uuid.UUID(bob["user"]["id"])
    assert role_row.conversation_id == uuid.UUID(conversation_id)
    assert role_row.detail["role"] == "admin"

    remove_row = next(row for row in rows if row.action == "conversation.member.removed")
    assert remove_row.actor_id == uuid.UUID(alice["user"]["id"])
    assert remove_row.target_id == uuid.UUID(carol["user"]["id"])
    assert remove_row.conversation_id == uuid.UUID(conversation_id)


def _envelope(recipients: list[str]) -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3Q"},
        "keys": {rid: {"epk": "ZXBr", "iv": "aXY=", "ct": "dw=="} for rid in recipients},
    }


@pytest.mark.integration
async def test_message_recall_is_audited(client: AsyncClient) -> None:
    """撤回经领域事件写入审计（M3-OPS-2 / M3-OPS-4）。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    created = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    conversation_id = created.json()["id"]

    sent = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={
            "client_msg_id": f"m-{uuid.uuid4().hex[:10]}",
            "content": _envelope([alice["user"]["id"], bob["user"]["id"]]),
        },
        headers=alice["headers"],
    )
    assert sent.status_code == 201, sent.text
    message_id = sent.json()["id"]

    recalled = await client.post(f"{API}/messages/{message_id}/recall", headers=alice["headers"])
    assert recalled.status_code == 200, recalled.text

    rows = await _audit_rows()
    recall_row = next(row for row in rows if row.action == "message.recalled")
    assert recall_row.actor_id == uuid.UUID(alice["user"]["id"])
    assert recall_row.target_id == uuid.UUID(message_id)
    assert recall_row.conversation_id == uuid.UUID(conversation_id)
    assert recall_row.target_type == "message"
