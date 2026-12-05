"""群成员/群资料事件的 WS 广播（M3-GROUP-C3）。

- 入群、退群、被移出、角色变更、群资料变更都会推给相关成员；
- 被移除者本人也会收到事件（客户端据此禁用输入并退出会话）；
- 收件人在事件发布时一次算好，realtime 回调不查库。
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from tests.integration.test_realtime_ws import WSClient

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
            "title": "事件测试群",
            "member_ids": [member["user"]["id"] for member in members],
        },
        headers=owner["headers"],
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


@pytest.mark.integration
async def test_group_member_and_profile_events_are_broadcast(app: Any, client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    conversation_id = await _group(client, alice, [bob])

    async with (
        WSClient(app, alice["tokens"]["access_token"]) as alice_ws,
        WSClient(app, bob["tokens"]["access_token"]) as bob_ws,
    ):
        invited = await client.post(
            f"{API}/conversations/{conversation_id}/members",
            json={"member_ids": [carol["user"]["id"]]},
            headers=alice["headers"],
        )
        assert invited.status_code == 200, invited.text

        joined_alice = await alice_ws.wait_for("conversation.member.joined")
        joined_bob = await bob_ws.wait_for("conversation.member.joined")
        assert joined_alice["data"]["member_ids"] == [carol["user"]["id"]]
        assert joined_bob["data"]["member_ids"] == [carol["user"]["id"]]

        updated = await client.patch(
            f"{API}/conversations/{conversation_id}",
            json={"title": "新群名", "announcement": "今晚 8 点开会"},
            headers=alice["headers"],
        )
        assert updated.status_code == 200, updated.text

        profile_event = await bob_ws.wait_for("conversation.updated")
        assert profile_event["data"]["title"] == "新群名"
        assert profile_event["data"]["announcement"] == "今晚 8 点开会"

        promoted = await client.patch(
            f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
            json={"role": "admin"},
            headers=alice["headers"],
        )
        assert promoted.status_code == 200, promoted.text

        role_event = await bob_ws.wait_for("conversation.member.role_changed")
        assert role_event["data"]["member_id"] == bob["user"]["id"]
        assert role_event["data"]["role"] == "admin"


@pytest.mark.integration
async def test_removed_and_leaving_members_receive_events(app: Any, client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _group(client, alice, [bob])

    async with (
        WSClient(app, alice["tokens"]["access_token"]) as alice_ws,
        WSClient(app, bob["tokens"]["access_token"]) as bob_ws,
    ):
        removed = await client.delete(
            f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
            headers=alice["headers"],
        )
        assert removed.status_code == 204, removed.text

        # 剩余成员与被移除者本人都收到事件
        removed_bob = await bob_ws.wait_for("conversation.member.removed")
        removed_alice = await alice_ws.wait_for("conversation.member.removed")
        assert removed_bob["data"]["member_ids"] == [bob["user"]["id"]]
        assert removed_alice["data"]["member_ids"] == [bob["user"]["id"]]
        assert removed_bob["data"]["conversation_id"] == conversation_id

        # 被移除后不再有访问权限
        denied = await client.get(f"{API}/conversations/{conversation_id}", headers=bob["headers"])
        assert denied.status_code in {403, 404}

    # 重新邀请后主动退群：剩余成员收到 joined（恢复）和 left
    again = await client.post(
        f"{API}/conversations/{conversation_id}/members",
        json={"member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert again.status_code == 200, again.text

    async with (
        WSClient(app, alice["tokens"]["access_token"]) as alice_ws,
        WSClient(app, bob["tokens"]["access_token"]) as bob_ws,
    ):
        left = await client.delete(
            f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
            headers=bob["headers"],
        )
        assert left.status_code == 204, left.text

        left_event = await alice_ws.wait_for("conversation.member.left")
        self_left_event = await bob_ws.wait_for("conversation.member.left")
        assert left_event["data"]["member_ids"] == [bob["user"]["id"]]
        assert self_left_event["data"]["member_ids"] == [bob["user"]["id"]]
