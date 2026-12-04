"""发送者身份快照集成测试（普通用户 / Bot / 历史消息 / 成员信息）。

验证 `MessageService.send` 写入发送者展示信息快照，并经由 REST 消息输出、
历史分页、最后一条消息投影与同步增量正确暴露；Bot 绑定时写入成员 meta 供成员列表展示。
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from httpx import AsyncClient

from app.core.db import get_sessionmaker
from app.modules.conversations import ConversationRepository, ConversationService
from app.modules.messages import MessageRepository, MessageService

API = "/api/v1"


def _envelope(recipient_ids: list[str]) -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3QtaWRlbnRpdHk="},
        "keys": {
            recipient: {"epk": "ZXBr", "iv": "aXY=", "ct": "d3JhcHBlZC0="}
            for recipient in recipient_ids
        },
    }


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


async def _direct_conversation(
    client: AsyncClient, alice: dict[str, Any], bob: dict[str, Any]
) -> uuid.UUID:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


@pytest.mark.integration
async def test_user_message_exposes_sender_snapshot_everywhere(client: AsyncClient) -> None:
    """普通用户：发送者展示名/头像快照写入并暴露在发送响应、历史与最后一条消息投影。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)

    # 先取同步基线（消息发送前），再发送，验证增量补拉同样暴露
    baseline = await client.get(f"{API}/sync/state", headers=bob["headers"])

    sent = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={
            "client_msg_id": "snapshot-user-1",
            "kind": "text",
            "content": _envelope([alice["user"]["id"], bob["user"]["id"]]),
        },
        headers=alice["headers"],
    )
    assert sent.status_code == 201, sent.text
    assert sent.json()["sender_display_name"] == "alice"
    assert sent.json()["sender_avatar_url"] is None

    # 历史消息（GET /conversations/{id}/messages）
    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=bob["headers"]
    )
    item = page.json()["items"][0]
    assert item["sender_display_name"] == "alice"
    assert item["sender_avatar_url"] is None

    # 会话列表的最后一条消息投影
    listing = await client.get(f"{API}/conversations", headers=bob["headers"])
    conversation = next(c for c in listing.json()["items"] if c["id"] == str(conversation_id))
    assert conversation["last_message"]["sender_display_name"] == "alice"
    assert conversation["last_message"]["sender_avatar_url"] is None

    # 同步增量补拉同样暴露
    pulled = await client.get(
        f"{API}/sync/after",
        params={"cursor": baseline.json()["cursor"]},
        headers=bob["headers"],
    )
    synced = pulled.json()["messages"][0]["items"][0]
    assert synced["sender_display_name"] == "alice"
    assert synced["sender_avatar_url"] is None


@pytest.mark.integration
async def test_bot_message_persists_bot_name_and_avatar_snapshot(
    app: Any, client: AsyncClient, test_settings: Any
) -> None:
    """Bot：发送者展示名 = Bot.name，头像 = Bot.avatar_url，落库并暴露到历史。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    bot_id = uuid.uuid4()

    async with get_sessionmaker()() as session:
        await ConversationRepository(session).add_member(
            conversation_id=conversation_id,
            principal_type="bot",
            principal_id=bot_id,
            role="bot",
        )
        await session.commit()

        outcome = await MessageService(session, test_settings).append_principal_message(
            conversation_id=conversation_id,
            sender_type="bot",
            sender_id=bot_id,
            sender_display_name="会议助手",
            sender_avatar_url="https://example.com/bot.png",
            client_msg_id="snapshot-bot-1",
            content=_envelope([alice["user"]["id"], bob["user"]["id"]]),
        )

    assert outcome.sender_display_name == "会议助手"
    assert outcome.sender_avatar_url == "https://example.com/bot.png"

    # 落库后经 REST 历史接口暴露
    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=alice["headers"]
    )
    item = page.json()["items"][0]
    assert item["sender_display_name"] == "会议助手"
    assert item["sender_avatar_url"] == "https://example.com/bot.png"


@pytest.mark.integration
async def test_historical_message_without_snapshot_serves_defaults(
    client: AsyncClient,
) -> None:
    """历史消息（迁移前无快照）：输出回退为空串/None，不破坏历史与投影。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)

    async with get_sessionmaker()() as session:
        seq = await ConversationService(session).allocate_seq(conversation_id, at=datetime.now(UTC))
        await MessageRepository(session).create(
            conversation_id=conversation_id,
            seq=seq,
            sender_type="user",
            sender_id=uuid.UUID(alice["user"]["id"]),
            # 模拟迁移前入库、无展示名快照的历史消息
            sender_display_name="",
            sender_avatar_url=None,
            kind="text",
            content=_envelope([alice["user"]["id"], bob["user"]["id"]]),
            client_msg_id="historical-1",
            reply_to_message_id=None,
        )
        await session.commit()

    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=bob["headers"]
    )
    item = page.json()["items"][0]
    assert item["sender_display_name"] == ""
    assert item["sender_avatar_url"] is None

    listing = await client.get(f"{API}/conversations", headers=bob["headers"])
    conversation = next(c for c in listing.json()["items"] if c["id"] == str(conversation_id))
    assert conversation["last_message"]["sender_display_name"] == ""
    assert conversation["last_message"]["sender_avatar_url"] is None


@pytest.mark.integration
async def test_member_list_exposes_bot_meta_after_bind(client: AsyncClient) -> None:
    """Bot 绑定时把 name/avatar_url/trigger 写入成员 meta，成员列表可直接渲染。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    group = await client.post(
        f"{API}/conversations",
        json={"type": "group", "title": "项目组", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    conversation_id = uuid.UUID(group.json()["id"])

    bot = await client.post(
        f"{API}/bots",
        json={"name": "会议助手", "avatar_url": "https://example.com/bot.png"},
        headers=alice["headers"],
    )
    bot_id = uuid.UUID(bot.json()["id"])

    bind = await client.post(
        f"{API}/conversations/{conversation_id}/bots/{bot_id}",
        json={"trigger": "mention"},
        headers=alice["headers"],
    )
    assert bind.status_code == 200, bind.text

    members = await client.get(
        f"{API}/conversations/{conversation_id}/members", headers=alice["headers"]
    )
    bot_member = next(m for m in members.json() if m["principal_type"] == "bot")
    assert bot_member["principal_id"] == str(bot_id)
    assert bot_member["role"] == "bot"
    assert bot_member["meta"] == {
        "trigger": "mention",
        "name": "会议助手",
        "avatar_url": "https://example.com/bot.png",
    }

    # 普通用户成员 meta 为空对象，不携带 Bot 快照
    user_member = next(m for m in members.json() if m["principal_type"] == "user")
    assert user_member["meta"] == {}
