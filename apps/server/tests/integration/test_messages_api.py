"""消息模块集成测试（对应 TODO M1-MSG-6 的验收标准）。

覆盖：seq 连续无空洞、client_msg_id 幂等、分页边界、非成员 403、
以及本项目的隐私硬约束 —— **服务端只存密文信封，库里搜不到明文**。
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from httpx import AsyncClient

API = "/api/v1"

SECRET_TEXT = "这周的实验报告我来写"


def _envelope(recipient_ids: list[str], *, marker: str = "cipher") -> dict[str, Any]:
    """构造一个"看起来像密文"的信封；服务端不需要也无法解开它。"""
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": f"Y3Q-{marker}"},
        "keys": {
            recipient: {"epk": "ZXBr", "iv": "aXY=", "ct": f"d3JhcHBlZC0{marker}"}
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
) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={"type": "direct", "member_ids": [bob["user"]["id"]]},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    conversation_id: str = response.json()["id"]
    return conversation_id


@pytest.mark.integration
async def test_seq_is_continuous_and_read_cursor_moves_forward(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    recipients = [alice["user"]["id"], bob["user"]["id"]]

    seqs: list[int] = []
    for index in range(3):
        response = await client.post(
            f"{API}/conversations/{conversation_id}/messages",
            json={
                "client_msg_id": f"m-{index}",
                "kind": "text",
                "content": _envelope(recipients, marker=str(index)),
            },
            headers=alice["headers"],
        )
        assert response.status_code == 201, response.text
        seqs.append(response.json()["seq"])

    assert seqs == [1, 2, 3], "seq 必须连续且从 1 开始"

    # 会话 last_seq 同步推进；发送者自己未读数仍为 0（自己发的已读）
    listing = await client.get(f"{API}/conversations", headers=bob["headers"])
    conversation = next(item for item in listing.json()["items"] if item["id"] == conversation_id)
    assert conversation["last_seq"] == 3
    assert conversation["unread"] == 3

    read = await client.post(
        f"{API}/conversations/{conversation_id}/read", json={"seq": 2}, headers=bob["headers"]
    )
    assert read.status_code == 200
    assert read.json()["last_read_seq"] == 2
    assert read.json()["unread"] == 1

    # 只前进：回退请求被忽略
    back = await client.post(
        f"{API}/conversations/{conversation_id}/read", json={"seq": 1}, headers=bob["headers"]
    )
    assert back.json()["last_read_seq"] == 2


@pytest.mark.integration
async def test_client_msg_id_is_idempotent(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    payload = {
        "client_msg_id": "dup-1",
        "kind": "text",
        "content": _envelope([alice["user"]["id"], bob["user"]["id"]]),
    }

    first = await client.post(
        f"{API}/conversations/{conversation_id}/messages", json=payload, headers=alice["headers"]
    )
    second = await client.post(
        f"{API}/conversations/{conversation_id}/messages", json=payload, headers=alice["headers"]
    )
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    assert first.json()["seq"] == second.json()["seq"]

    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=alice["headers"]
    )
    assert len(page.json()["items"]) == 1, "重复 client_msg_id 只能入库一次"


@pytest.mark.integration
async def test_pagination_before_and_after(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    recipients = [alice["user"]["id"], bob["user"]["id"]]

    for index in range(5):
        await client.post(
            f"{API}/conversations/{conversation_id}/messages",
            json={
                "client_msg_id": f"p-{index}",
                "content": _envelope(recipients, marker=str(index)),
            },
            headers=alice["headers"],
        )

    latest = await client.get(
        f"{API}/conversations/{conversation_id}/messages?limit=2", headers=alice["headers"]
    )
    assert [item["seq"] for item in latest.json()["items"]] == [4, 5]
    assert latest.json()["has_more"] is True
    assert latest.json()["latest_seq"] == 5

    older = await client.get(
        f"{API}/conversations/{conversation_id}/messages?before_seq=4&limit=2",
        headers=alice["headers"],
    )
    assert [item["seq"] for item in older.json()["items"]] == [2, 3]

    # 离线补拉：只要 seq > 4 的
    after = await client.get(
        f"{API}/conversations/{conversation_id}/messages?after_seq=4", headers=alice["headers"]
    )
    assert [item["seq"] for item in after.json()["items"]] == [5]
    assert after.json()["has_more"] is False


@pytest.mark.integration
async def test_non_member_cannot_send_or_read(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    conversation_id = await _direct_conversation(client, alice, bob)

    sent = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": _envelope([alice["user"]["id"], bob["user"]["id"]])},
        headers=carol["headers"],
    )
    assert sent.status_code == 403

    read = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=carol["headers"]
    )
    assert read.status_code == 403


@pytest.mark.integration
async def test_content_must_be_cipher_envelope(client: AsyncClient) -> None:
    """明文不能通过校验：服务端只接受密文信封结构。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)

    plaintext = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"kind": "text", "content": {"text": SECRET_TEXT}},
        headers=alice["headers"],
    )
    assert plaintext.status_code == 422, plaintext.text

    missing_keys = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={
            "content": {
                "v": 1,
                "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
                "body": {"iv": "aXY=", "ct": "Y3Q="},
                "keys": {},
            }
        },
        headers=alice["headers"],
    )
    assert missing_keys.status_code == 422


@pytest.mark.integration
async def test_recall_clears_ciphertext(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)

    sent = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": _envelope([alice["user"]["id"], bob["user"]["id"]])},
        headers=alice["headers"],
    )
    message_id = sent.json()["id"]

    # 别人不能撤回
    denied = await client.post(f"{API}/messages/{message_id}/recall", headers=bob["headers"])
    assert denied.status_code == 403

    recalled = await client.post(f"{API}/messages/{message_id}/recall", headers=alice["headers"])
    assert recalled.status_code == 200, recalled.text
    assert recalled.json()["status"] == "recalled"
    assert recalled.json()["content"] == {}, "撤回后必须清空密文正文"


@pytest.mark.integration
async def test_server_stores_only_ciphertext(client: AsyncClient) -> None:
    """隐私硬约束：把入库的 content 原样读回来，必须是密文信封而不是明文。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    envelope = _envelope([alice["user"]["id"], bob["user"]["id"]])

    await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": envelope},
        headers=alice["headers"],
    )

    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=bob["headers"]
    )
    stored = page.json()["items"][0]["content"]

    assert stored == envelope, "服务端应原样保存客户端信封"
    assert "ct" in stored["body"]
    dumped = json.dumps(stored, ensure_ascii=False)
    assert SECRET_TEXT not in dumped, "库里不能出现明文"
    assert set(stored["keys"]) == {alice["user"]["id"], bob["user"]["id"]}
    # 接收者标识是用户 ID，不是明文
    uuid.UUID(next(iter(stored["keys"])))


@pytest.mark.integration
async def test_read_publishes_message_read_event(client: AsyncClient) -> None:
    """M1-MSG-5：已读游标推进时要发 message.read 领域事件（供 realtime / sync 消费）。"""
    from app.core.events import DomainEvent, get_event_bus

    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": _envelope([alice["user"]["id"], bob["user"]["id"]])},
        headers=alice["headers"],
    )

    captured: list[DomainEvent] = []

    async def handler(event: DomainEvent) -> None:
        captured.append(event)

    bus = get_event_bus()
    bus.subscribe("message.read", handler)
    try:
        response = await client.post(
            f"{API}/conversations/{conversation_id}/read",
            json={"seq": 1},
            headers=bob["headers"],
        )
    finally:
        bus.unsubscribe("message.read", handler)

    assert response.status_code == 200, response.text
    assert response.json()["last_read_seq"] == 1
    assert response.json()["unread"] == 0
    assert captured, "应发布 message.read 事件"
    payload = captured[-1].payload
    assert getattr(payload, "conversation_id", None) is not None
    assert getattr(payload, "last_read_seq", None) == 1


def _kem_envelope(
    recipient_ids: list[str],
    *,
    algorithm: str = "ML-KEM-768+HKDF-SHA256+AES-256-GCM",
) -> dict[str, Any]:
    """v2 KEM 信封：服务端只校验结构（kem_ct/iv/ct），不感知 KEM 实现。"""
    return {
        "v": 2,
        "alg": algorithm,
        "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3Qta2VtLWVudmVsb3Bl"},
        "keys": {
            recipient: {
                "kem_ct": "a2VtLWN0",
                "iv": "aXYtMDAwMDAwMDA=",
                "ct": "d3JhcHBlZC1kZWs=",
            }
            for recipient in recipient_ids
        },
    }


@pytest.mark.integration
async def test_kem_envelope_v2_is_accepted_and_persisted(client: AsyncClient) -> None:
    """客户端 ML-KEM/PolarLAC 加密的 v2 信封应被接受并原样保存。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    envelope = _kem_envelope([alice["user"]["id"], bob["user"]["id"]])

    response = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": envelope},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    assert response.json()["content"]["v"] == 2

    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=bob["headers"]
    )
    stored = page.json()["items"][0]["content"]
    assert stored == envelope, "服务端应原样保存 v2 KEM 信封"
    assert "kem_ct" in next(iter(stored["keys"].values()))
    assert SECRET_TEXT not in json.dumps(stored, ensure_ascii=False)


@pytest.mark.integration
async def test_kem_envelope_v2_requires_kem_ct(client: AsyncClient) -> None:
    """v2 信封缺少 kem_ct（误用 v1 的 epk）应被拒绝。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    broken = _kem_envelope([alice["user"]["id"], bob["user"]["id"]])
    for wrapped in broken["keys"].values():
        wrapped.pop("kem_ct")
        wrapped["epk"] = "ZXBr"

    response = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": broken},
        headers=alice["headers"],
    )
    assert response.status_code == 422, response.text


@pytest.mark.integration
async def test_polarlac_envelope_v2_is_accepted(client: AsyncClient) -> None:
    """服务端对 LAC（PolarLAC）信封与 KEM 一样只做结构校验并接收。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _direct_conversation(client, alice, bob)
    envelope = _kem_envelope(
        [alice["user"]["id"], bob["user"]["id"]],
        algorithm="POLARLAC-256+HKDF-SHA256+AES-256-GCM",
    )

    response = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"content": envelope},
        headers=alice["headers"],
    )
    assert response.status_code == 201, response.text
    page = await client.get(
        f"{API}/conversations/{conversation_id}/messages", headers=bob["headers"]
    )
    stored = page.json()["items"][0]["content"]
    assert stored["alg"] == "POLARLAC-256+HKDF-SHA256+AES-256-GCM"
    assert "kem_ct" in next(iter(stored["keys"].values()))
