"""会话模块集成测试（对应 TODO M1-CONV-6 的验收标准）。

覆盖：两账号建单聊、重复创建复用、列表可见、非成员 403、不存在 404、
置顶/免打扰、已读游标只前进。
"""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

API = "/api/v1"


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


@pytest.mark.integration
async def test_direct_conversation_is_idempotent(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")

    first = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert first.status_code == 201, first.text
    conversation = first.json()
    assert conversation["type"] == "direct"
    assert conversation["last_seq"] == 0
    assert conversation["unread"] == 0
    assert conversation["my_role"] == "member"

    # 重复创建 → 复用同一会话
    second = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert second.status_code == 201
    assert second.json()["id"] == conversation["id"]

    # 反向创建也应复用（bob → alice）
    reverse = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [alice["user"]["id"]]},
        headers=bob["headers"],
    )
    assert reverse.status_code == 201
    assert reverse.json()["id"] == conversation["id"]

    # 双方列表都能看到
    for headers in (alice["headers"], bob["headers"]):
        listing = await client.get(f"{API}/conversations", headers=headers)
        assert listing.status_code == 200
        ids = [item["id"] for item in listing.json()["items"]]
        assert conversation["id"] in ids


@pytest.mark.integration
async def test_non_member_gets_403_and_missing_gets_404(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")

    created = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    conversation_id = created.json()["id"]

    # 非成员：403
    forbidden = await client.get(f"{API}/conversations/{conversation_id}", headers=carol["headers"])
    assert forbidden.status_code == 403, forbidden.text
    assert forbidden.json()["code"] == "FORBIDDEN"

    # 不存在：404
    missing = await client.get(
        f"{API}/conversations/00000000-0000-0000-0000-000000000000", headers=alice["headers"]
    )
    assert missing.status_code == 404


@pytest.mark.integration
async def test_pin_mute_and_read_cursor(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    created = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    conversation_id = created.json()["id"]

    patched = await client.patch(
        f"{API}/conversations/{conversation_id}",
        json={"pinned": True, "muted": True},
        headers=alice["headers"],
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["pinned"] is True
    assert patched.json()["muted"] is True

    # 已读游标：没有消息时也不能越过 last_seq
    read = await client.post(
        f"{API}/conversations/{conversation_id}/read", json={"seq": 5}, headers=alice["headers"]
    )
    assert read.status_code == 200, read.text
    assert read.json()["last_read_seq"] == 0
    assert read.json()["unread"] == 0


@pytest.mark.integration
async def test_group_requires_title_and_members(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")

    no_title = await client.post(
        f"{API}/conversations",
        json={"type": "group", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert no_title.status_code == 422

    created = await client.post(
        f"{API}/conversations",
        json={
            "type": "group",
            "title": "课程设计小组",
            "member_ids": [bob["user"]["id"], carol["user"]["id"]],
        },
        headers=alice["headers"],
    )
    assert created.status_code == 201, created.text
    conversation = created.json()
    assert conversation["type"] == "group"
    assert conversation["my_role"] == "owner"

    members = await client.get(
        f"{API}/conversations/{conversation['id']}/members", headers=alice["headers"]
    )
    assert members.status_code == 200
    roles = {item["principal_id"]: item["role"] for item in members.json()}
    assert roles[alice["user"]["id"]] == "owner"
    assert len(roles) == 3
