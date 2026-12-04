"""M3-GROUP-C4：退出/被移出后重新邀请应恢复成员。"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient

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


async def _group(client: AsyncClient, owner: dict[str, Any], members: list[dict[str, Any]]) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={
            "type": "group",
            "title": "重邀测试",
            "member_ids": [m["user"]["id"] for m in members],
        },
        headers=owner["headers"],
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


@pytest.mark.integration
async def test_reinvited_member_is_reactivated(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _group(client, alice, [bob])

    removed = await client.delete(
        f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
        headers=alice["headers"],
    )
    assert removed.status_code == 204

    # 被移除后看不到会话
    after_remove = await client.get(
        f"{API}/conversations/{conversation_id}", headers=bob["headers"]
    )
    assert after_remove.status_code in {403, 404}

    # 重新邀请：应恢复为活跃成员，而不是「已存在 → 跳过」
    readded = await client.post(
        f"{API}/conversations/{conversation_id}/members",
        json={"member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert readded.status_code == 200, readded.text

    members = await client.get(
        f"{API}/conversations/{conversation_id}/members", headers=alice["headers"]
    )
    assert members.status_code == 200, members.text
    rows = {m["principal_id"]: m for m in members.json()}
    assert rows[bob["user"]["id"]]["left_at"] is None

    # 恢复后可以正常拉历史、发消息
    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=bob["headers"]
    )
    assert page.status_code == 200
    sent = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        headers=bob["headers"],
        json={
            "client_msg_id": f"m-{uuid.uuid4().hex[:10]}",
            "content": {
                "v": 1,
                "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
                "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3Q"},
                "keys": {
                    alice["user"]["id"]: {"epk": "ZXBr", "iv": "aXY=", "ct": "dw=="},
                    bob["user"]["id"]: {"epk": "ZXBr", "iv": "aXY=", "ct": "dw=="},
                },
            },
        },
    )
    assert sent.status_code == 201, sent.text


@pytest.mark.integration
async def test_reinvite_keeps_limit_and_idempotent_for_active_member(
    client: AsyncClient,
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _group(client, alice, [bob])

    # 已在群里的成员重复邀请：幂等成功、不重复计数
    again = await client.post(
        f"{API}/conversations/{conversation_id}/members",
        json={"member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert again.status_code == 200, again.text
    members = await client.get(
        f"{API}/conversations/{conversation_id}/members", headers=alice["headers"]
    )
    assert len(members.json()) == 2


@pytest.mark.integration
async def test_duplicate_member_ids_in_one_request(client: AsyncClient) -> None:
    """同一请求里重复的 ID 只应加一次；旧实现会在复合主键上抛 IntegrityError（500）。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    conversation_id = await _group(client, alice, [bob])

    carol_id = carol["user"]["id"]
    response = await client.post(
        f"{API}/conversations/{conversation_id}/members",
        json={"member_ids": [carol_id, carol_id]},
        headers=alice["headers"],
    )
    assert response.status_code == 200, response.text

    members = await client.get(
        f"{API}/conversations/{conversation_id}/members", headers=alice["headers"]
    )
    carol_rows = [m for m in members.json() if m["principal_id"] == carol_id]
    assert len(carol_rows) == 1
    assert carol_rows[0]["left_at"] is None
