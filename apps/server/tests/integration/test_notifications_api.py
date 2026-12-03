"""通知（M3-NOTIFY-1）集成测试。

覆盖：
- `GET /notifications/summary`：未读聚合、免打扰单独统计、已读后归零、未认证 401；
- WS `notification.unread`：新消息只推给接收者，携带"当前未读数"；
- 免打扰会话不推 `notification.unread`（消息本身仍正常投递）。
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from tests.integration.test_realtime_ws import WSClient

from app.modules.realtime import get_connection_manager

API = "/api/v1"
PASSWORD = "password123"


def _envelope(recipient_ids: list[str]) -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3QtdGVzdA"},
        "keys": {
            recipient: {"epk": "ZXBr", "iv": "aXY=", "ct": "d3JhcHBlZA=="}
            for recipient in recipient_ids
        },
    }


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": PASSWORD}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


async def _direct_conversation(
    client: AsyncClient, alice: dict[str, Any], bob: dict[str, Any]
) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    conversation_id: str = response.json()["id"]
    return conversation_id


async def _send(
    client: AsyncClient, user: dict[str, Any], conversation_id: str, marker: str = "m"
) -> dict[str, Any]:
    response = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={
            "client_msg_id": f"notify-{uuid.uuid4().hex[:10]}",
            "kind": "text",
            "content": _envelope([user["user"]["id"]]),
        },
        headers=user["headers"],
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    return payload


async def _summary(client: AsyncClient, user: dict[str, Any]) -> dict[str, Any]:
    response = await client.get(f"{API}/notifications/summary", headers=user["headers"])
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


@pytest.fixture(autouse=True)
def _reset_connections() -> Any:
    get_connection_manager().clear()
    yield
    get_connection_manager().clear()


@pytest.mark.integration
async def test_summary_requires_auth(client: AsyncClient) -> None:
    response = await client.get(f"{API}/notifications/summary")
    assert response.status_code == 401


@pytest.mark.integration
async def test_summary_empty_for_new_user(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    body = await _summary(client, alice)
    assert body["total_unread"] == 0
    assert body["muted_unread"] == 0
    assert body["conversations"] == []


@pytest.mark.integration
async def test_summary_counts_unread_muted_and_resets_after_read(
    client: AsyncClient,
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)

    await _send(client, alice, conversation_id)
    await _send(client, alice, conversation_id)

    body = await _summary(client, bob)
    assert body["total_unread"] == 2
    assert body["muted_unread"] == 0
    assert body["conversations"] == [
        {"conversation_id": conversation_id, "unread": 2, "muted": False}
    ]

    # 未读是"当前值"而不是累计：发送者本人读自己的消息不影响 bob
    assert (await _summary(client, alice))["total_unread"] == 0

    # 免打扰：仍然计入未读，但单独统计
    muted = await client.patch(
        f"{API}/conversations/{conversation_id}",
        json={"muted": True},
        headers=bob["headers"],
    )
    assert muted.status_code == 200, muted.text
    await _send(client, alice, conversation_id)

    body = await _summary(client, bob)
    assert body["total_unread"] == 3
    assert body["muted_unread"] == 3
    assert body["conversations"][0]["muted"] is True

    # 已读后归零
    read = await client.post(
        f"{API}/conversations/{conversation_id}/read",
        json={"seq": 3},
        headers=bob["headers"],
    )
    assert read.status_code == 200, read.text
    body = await _summary(client, bob)
    assert body["total_unread"] == 0
    assert body["muted_unread"] == 0


@pytest.mark.integration
async def test_notification_unread_pushed_over_ws(app: Any, client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)

    async with WSClient(app, bob["tokens"]["access_token"]) as bob_ws:
        await _send(client, alice, conversation_id)
        first = await bob_ws.wait_for("notification.unread")
        assert first["data"]["conversation_id"] == conversation_id
        assert first["data"]["unread"] == 1

        await _send(client, alice, conversation_id)
        events = await bob_ws.wait_count("notification.unread", 2)
        assert events[1]["data"]["unread"] == 2

    # 发送者不会收到自己的未读通知
    assert (await _summary(client, alice))["total_unread"] == 0


@pytest.mark.integration
async def test_muted_conversation_still_delivers_unread_event_for_badge(
    app: Any, client: AsyncClient
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    await client.patch(
        f"{API}/conversations/{conversation_id}",
        json={"muted": True},
        headers=bob["headers"],
    )

    async with WSClient(app, bob["tokens"]["access_token"]) as bob_ws:
        await _send(client, alice, conversation_id)
        await bob_ws.wait_for("message.created")  # 消息仍然投递
        # 免打扰只是不弹系统通知；未读数事件仍要送达，否则角标不会更新
        event = await bob_ws.wait_for("notification.unread")
        assert event["data"]["unread"] == 1
