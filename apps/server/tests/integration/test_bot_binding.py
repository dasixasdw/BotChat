"""Bot 会话绑定 / 解绑（M2-BOT-2）集成测试。"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient

from app.core.db import get_sessionmaker
from app.modules.conversations import ConversationService

API = "/api/v1"


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


async def _create_group(
    client: AsyncClient, owner: dict[str, Any], member_ids: list[str]
) -> uuid.UUID:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "group", "title": "项目组", "member_ids": member_ids},
        headers=owner["headers"],
    )
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def _create_bot(client: AsyncClient, owner: dict[str, Any]) -> uuid.UUID:
    response = await client.post(f"{API}/bots", json={"name": "助手"}, headers=owner["headers"])
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def _bot_member_ids(conversation_id: uuid.UUID) -> list[uuid.UUID]:
    async with get_sessionmaker()() as session:
        return await ConversationService(session).get_bot_member_ids(conversation_id)


@pytest.mark.integration
async def test_bind_unbind_lifecycle(client: AsyncClient) -> None:
    alice = await _register(client, "alicebind")
    bob = await _register(client, "bobbind")
    conversation_id = await _create_group(client, alice, [bob["user"]["id"]])
    bot_id = await _create_bot(client, alice)

    bind_path = f"{API}/conversations/{conversation_id}/bots/{bot_id}"

    # 绑定成功，Bot 成为 bot 成员
    response = await client.post(bind_path, headers=alice["headers"])
    assert response.status_code == 200, response.text
    assert response.json()["id"] == str(bot_id)
    assert await _bot_member_ids(conversation_id) == [bot_id]

    # 重复绑定幂等
    response = await client.post(bind_path, headers=alice["headers"])
    assert response.status_code == 200, response.text
    assert await _bot_member_ids(conversation_id) == [bot_id]

    # 解绑成功，Bot 失去成员资格
    response = await client.delete(bind_path, headers=alice["headers"])
    assert response.status_code == 204, response.text
    assert await _bot_member_ids(conversation_id) == []

    # 重复解绑幂等
    response = await client.delete(bind_path, headers=alice["headers"])
    assert response.status_code == 204, response.text

    # 重新绑定（复用原成员行重新激活）
    response = await client.post(bind_path, headers=alice["headers"])
    assert response.status_code == 200, response.text
    assert await _bot_member_ids(conversation_id) == [bot_id]


@pytest.mark.integration
async def test_bind_permissions(client: AsyncClient) -> None:
    alice = await _register(client, "aliceperm")
    bob = await _register(client, "bobperm")
    conversation_id = await _create_group(client, alice, [bob["user"]["id"]])
    alice_bot = await _create_bot(client, alice)

    # bob 不是 Bot owner → 不能绑定 alice 的 Bot
    response = await client.post(
        f"{API}/conversations/{conversation_id}/bots/{alice_bot}", headers=bob["headers"]
    )
    assert response.status_code == 403, response.text

    # bob 自己的 Bot，但 bob 是 group 的 member（无 member_add）→ 不能绑定
    bob_bot = await _create_bot(client, bob)
    response = await client.post(
        f"{API}/conversations/{conversation_id}/bots/{bob_bot}", headers=bob["headers"]
    )
    assert response.status_code == 403, response.text

    # alice 是 owner，可以绑定自己的 Bot
    response = await client.post(
        f"{API}/conversations/{conversation_id}/bots/{alice_bot}", headers=alice["headers"]
    )
    assert response.status_code == 200, response.text


@pytest.mark.integration
async def test_bind_errors(client: AsyncClient) -> None:
    alice = await _register(client, "aliceerr")
    bob = await _register(client, "boberr")
    conversation_id = await _create_group(client, alice, [bob["user"]["id"]])
    bot_id = await _create_bot(client, alice)

    # Bot 不存在 → 404
    ghost_bot = uuid.uuid4()
    response = await client.post(
        f"{API}/conversations/{conversation_id}/bots/{ghost_bot}", headers=alice["headers"]
    )
    assert response.status_code == 404, response.text

    # 会话不存在 → 404
    ghost_conversation = uuid.uuid4()
    response = await client.post(
        f"{API}/conversations/{ghost_conversation}/bots/{bot_id}", headers=alice["headers"]
    )
    assert response.status_code == 404, response.text

    # 非会话成员操作 → 403
    carol = await _register(client, "carolerr")
    carol_bot = await _create_bot(client, carol)
    response = await client.post(
        f"{API}/conversations/{conversation_id}/bots/{carol_bot}", headers=carol["headers"]
    )
    assert response.status_code == 403, response.text
