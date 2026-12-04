"""Principal 泛化集成测试（消息发送 / 成员校验 / 收件人与未读过滤）。

验证 `MessageService.send` 与 `ConversationService.require_principal` 对 `user` / `bot`
两种主体的兼容性，以及 Bot 不进入人类用户的收件人 / 未读统计。
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient

from app.core.db import get_sessionmaker
from app.core.errors import ForbiddenError
from app.core.events import DomainEvent
from app.core.principals import PrincipalInfo
from app.modules.conversations import ConversationRepository, ConversationService
from app.modules.messages import (
    EVENT_MESSAGE_CREATED,
    MessageCreatedPayload,
    MessageSendRequest,
    MessageService,
)

API = "/api/v1"


def _envelope_v2(recipient_ids: list[str]) -> dict[str, Any]:
    """构造一个结构合法的 v2 密文信封（服务端不解密，只校验结构）。"""
    return {
        "v": 2,
        "alg": "ML-KEM-768+HKDF-SHA256+AES-256-GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3QtY2lwaGVy"},
        "keys": {
            recipient: {"kem_ct": "a2VtLWN0", "iv": "aXY=", "ct": "d3JhcHBlZC0="}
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
async def test_bot_sends_message_as_bot_principal(
    app: Any, client: AsyncClient, test_settings: Any
) -> None:
    alice = await _register(client, "alice1")
    bob = await _register(client, "bob1")
    conversation_id = await _direct_conversation(client, alice, bob)

    bot_id = uuid.uuid4()

    captured: list[MessageCreatedPayload] = []

    async def _capture(event: DomainEvent) -> None:
        if isinstance(event.payload, MessageCreatedPayload):
            captured.append(event.payload)

    app.state.event_bus.subscribe(EVENT_MESSAGE_CREATED, _capture)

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
            sender_avatar_url=None,
            client_msg_id="bot-msg-1",
            content=_envelope_v2([alice["user"]["id"], bob["user"]["id"]]),
        )

    assert outcome.sender_type == "bot"
    assert outcome.sender_id == bot_id

    assert len(captured) == 1
    payload = captured[0]
    assert payload.sender_type == "bot"
    assert payload.sender_id == bot_id
    assert payload.sender_display_name == "会议助手"
    # 收件人只含人类用户，不含 Bot
    assert set(payload.recipient_ids) == {
        uuid.UUID(alice["user"]["id"]),
        uuid.UUID(bob["user"]["id"]),
    }
    # 未读统计只按用户维度，Bot 不参与
    assert set(payload.recipient_unread) == {alice["user"]["id"], bob["user"]["id"]}
    assert str(bot_id) not in payload.recipient_unread


@pytest.mark.integration
async def test_user_send_keeps_user_principal_and_recipients(
    app: Any, client: AsyncClient, test_settings: Any
) -> None:
    alice = await _register(client, "alice2")
    bob = await _register(client, "bob2")
    conversation_id = await _direct_conversation(client, alice, bob)

    captured: list[MessageCreatedPayload] = []

    async def _capture(event: DomainEvent) -> None:
        if isinstance(event.payload, MessageCreatedPayload):
            captured.append(event.payload)

    app.state.event_bus.subscribe(EVENT_MESSAGE_CREATED, _capture)

    async with get_sessionmaker()() as session:
        from app.modules.users import UserService

        user = await UserService(session).get_by_id(uuid.UUID(alice["user"]["id"]))
        outcome = await MessageService(session, test_settings).send(
            user=user,
            conversation_id=conversation_id,
            payload=MessageSendRequest(
                client_msg_id="user-msg-1",
                kind="text",
                content=_envelope_v2([bob["user"]["id"]]),
            ),
        )

    assert outcome.message.sender_type == "user"
    assert outcome.message.sender_id == uuid.UUID(alice["user"]["id"])

    assert len(captured) == 1
    # 用户发送：收件人为「除发送者外的其他用户成员」
    assert captured[0].recipient_ids == [uuid.UUID(bob["user"]["id"])]


@pytest.mark.integration
async def test_require_principal_rejects_non_member_bot(
    app: Any, client: AsyncClient, test_settings: Any
) -> None:
    alice = await _register(client, "alice3")
    bob = await _register(client, "bob3")
    conversation_id = await _direct_conversation(client, alice, bob)
    ghost = PrincipalInfo(type="bot", id=uuid.uuid4(), display_name="ghost", avatar_url=None)

    async with get_sessionmaker()() as session:
        with pytest.raises(ForbiddenError, match="不是该会话的成员"):
            await ConversationService(session).require_principal(
                principal_type="bot",
                principal_id=ghost.id,
                conversation_id=conversation_id,
                action="message.send",
            )


@pytest.mark.integration
async def test_member_id_queries_split_users_and_bots(
    app: Any, client: AsyncClient, test_settings: Any
) -> None:
    alice = await _register(client, "alice4")
    bob = await _register(client, "bob4")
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

        service = ConversationService(session)
        user_ids = await service.get_user_member_ids(conversation_id)
        bot_ids = await service.get_bot_member_ids(conversation_id)

    assert set(user_ids) == {
        uuid.UUID(alice["user"]["id"]),
        uuid.UUID(bob["user"]["id"]),
    }
    assert bot_ids == [bot_id]
