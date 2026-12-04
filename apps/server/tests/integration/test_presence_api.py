"""在线状态接口与事件集成测试（M2-PRES-2/3）。

- 查询接口：自己 / 有共同会话 / 陌生人；
- 会话成员在线状态列表；
- WS 连接与断开触发 `presence.update`，只推给有共同会话的人。
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from tests.integration.test_realtime_ws import WSClient

API = "/api/v1"


def _frame(event_type: str, data: dict[str, Any]) -> dict[str, Any]:
    return {
        "v": 1,
        "id": f"{event_type}-{uuid.uuid4().hex[:8]}",
        "type": event_type,
        "ts": 1767225600000,
        "data": data,
    }


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    username = f"{username}{uuid.uuid4().hex[:6]}"
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


async def _direct(client: AsyncClient, alice: dict[str, Any], bob: dict[str, Any]) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


@pytest.mark.integration
async def test_presence_query_self_and_shared(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    await _direct(client, alice, bob)

    own = await client.get(f"{API}/users/{alice['user']['id']}/presence", headers=alice["headers"])
    assert own.status_code == 200
    assert own.json()["online"] is False

    shared = await client.get(f"{API}/users/{bob['user']['id']}/presence", headers=alice["headers"])
    assert shared.status_code == 200

    stranger = await client.get(
        f"{API}/users/{carol['user']['id']}/presence", headers=alice["headers"]
    )
    assert stranger.status_code == 403


@pytest.mark.integration
async def test_conversation_presence_lists_members(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct(client, alice, bob)

    response = await client.get(
        f"{API}/conversations/{conversation_id}/presence", headers=alice["headers"]
    )
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    assert {item["user_id"] for item in items} == {alice["user"]["id"], bob["user"]["id"]}
    assert all(item["online"] is False for item in items)


@pytest.mark.integration
async def test_conversation_presence_requires_membership(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    conversation_id = await _direct(client, alice, bob)

    response = await client.get(
        f"{API}/conversations/{conversation_id}/presence", headers=carol["headers"]
    )
    assert response.status_code in {403, 404}


@pytest.mark.integration
async def test_ws_connect_and_disconnect_broadcast_presence(app: Any, client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    await _direct(client, alice, bob)

    async with WSClient(app, alice["tokens"]["access_token"]) as alice_ws:
        async with WSClient(app, bob["tokens"]["access_token"]) as _bob_ws:
            online = await alice_ws.wait_for("presence.update")
            assert online["data"]["user_id"] == bob["user"]["id"]
            assert online["data"]["online"] is True

            # 在线状态可查询
            query = await client.get(
                f"{API}/users/{bob['user']['id']}/presence", headers=alice["headers"]
            )
            assert query.json()["online"] is True

        events = await alice_ws.wait_count("presence.update", 2)
        offline = events[1]
        assert offline["data"]["user_id"] == bob["user"]["id"]
        assert offline["data"]["online"] is False


@pytest.mark.integration
async def test_presence_not_broadcast_to_strangers(app: Any, client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    await _direct(client, alice, bob)

    async with (
        WSClient(app, carol["tokens"]["access_token"]) as carol_ws,
        WSClient(app, bob["tokens"]["access_token"]),
    ):
        # 陌生人不该收到 bob 的 presence 事件：用 ping/pong 作为栅栏，随后确认无事件
        carol_ws.send(_frame("ping", {"nonce": "fence"}))
        await carol_ws.wait_for("pong")
        assert carol_ws.ws.of_type("presence.update") == []


@pytest.mark.integration
async def test_ping_refreshes_ttl(app: Any, client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    await _direct(client, alice, bob)

    async with WSClient(app, bob["tokens"]["access_token"]) as bob_ws:
        bob_ws.send(_frame("ping", {"nonce": "heartbeat"}))
        await bob_ws.wait_for("pong")
        record = await client.get(
            f"{API}/users/{bob['user']['id']}/presence", headers=bob["headers"]
        )
        assert record.json()["online"] is True
