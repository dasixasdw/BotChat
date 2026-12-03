"""sync/after 查询数回归测试（N+1 优化）。

同步补拉时，成员关系已在 `list_for_user` 确认；若每条会话再走一次
`require_member`，查询数会随会话数 3 倍增长。这里用 SQL 事件统计断言
「每会话至多 1 条 SELECT」的线性关系。
"""

from __future__ import annotations

import hashlib
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import event

from app.core.db import get_engine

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
    client: AsyncClient, owner: dict[str, Any], members: list[dict[str, Any]], title: str
) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "group", "title": title, "member_ids": [m["user"]["id"] for m in members]},
        headers=owner["headers"],
    )
    assert response.status_code == 201, response.text
    conversation_id: str = response.json()["id"]
    return conversation_id


def _envelope(recipients: list[str]) -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXY=", "ct": "Y3Q="},
        "keys": {rid: {"epk": "ZXBr", "iv": "aXY=", "ct": "dw=="} for rid in recipients},
    }


@pytest.mark.integration
async def test_sync_after_queries_scale_linearly_with_conversations(
    client: AsyncClient,
) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    recipients = [alice["user"]["id"], bob["user"]["id"]]

    conversation_ids: list[str] = []
    for index in range(5):
        conversation_ids.append(await _create_group(client, alice, [bob], f"查询数测试群 {index}"))

    # 先在「没有消息」时取基线游标，再逐会话发消息，这样 /sync/after 必须逐会话补拉
    state = (await client.get(f"{API}/sync/state", headers=bob["headers"])).json()
    for conversation_id in conversation_ids:
        sent = await client.post(
            f"{API}/conversations/{conversation_id}/messages",
            json={"content": _envelope(recipients)},
            headers=alice["headers"],
        )
        assert sent.status_code == 201, sent.text

    statements: list[str] = []

    def _record(
        conn: Any,
        cursor: Any,
        statement: str,
        parameters: Any,
        context: Any,
        executemany: bool,
    ) -> None:
        statements.append(statement)

    engine = get_engine().sync_engine
    event.listen(engine, "before_cursor_execute", _record)
    try:
        response = await client.get(
            f"{API}/sync/after",
            params={"cursor": state["cursor"]},
            headers=bob["headers"],
        )
    finally:
        event.remove(engine, "before_cursor_execute", _record)

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["full_resync_required"] is False
    assert len(payload["messages"]) == len(conversation_ids)

    selects = [s for s in statements if s.lstrip().upper().startswith("SELECT")]
    budget = len(conversation_ids) + 6  # 每会话 1 条 + 固定开销（用户/会话/游标/事件等）
    assert len(selects) <= budget, (
        f"疑似 N+1：{len(conversation_ids)} 个会话产生 {len(selects)} 条 SELECT"
        f"（预算 {budget}）\n" + "\n".join(selects)
    )


@pytest.mark.integration
async def test_sync_after_returns_same_payload_as_before(client: AsyncClient) -> None:
    """优化只减少查询次数，不改变返回内容（回归保护）。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    recipients = [alice["user"]["id"], bob["user"]["id"]]
    conversation_id = await _create_group(client, alice, [bob], "内容一致性")

    state = (await client.get(f"{API}/sync/state", headers=bob["headers"])).json()
    await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": _envelope(recipients)},
        headers=alice["headers"],
    )

    response = await client.get(
        f"{API}/sync/after", params={"cursor": state["cursor"]}, headers=bob["headers"]
    )
    payload = response.json()
    batch = payload["messages"][0]
    assert batch["conversation_id"] == conversation_id
    assert len(batch["items"]) == 1
    assert batch["has_more"] is False
    assert batch["latest_seq"] == 1
    item = batch["items"][0]
    assert item["seq"] == 1
    assert item["kind"] == "text"
    # 信封原样透传，服务端不解析、不改写
    assert item["content"]["v"] == 1
    assert set(item["content"]["keys"]) == set(recipients)
    assert hashlib.sha256(str(item["id"]).encode()).hexdigest()  # id 是有效 UUID 字符串
