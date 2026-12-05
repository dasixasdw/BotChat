"""会话内文件传输（M3-FILES-CHAT）集成测试。

覆盖：
- 成员上传/下载、非成员 403；
- 被移出后 403（含上传者本人在退出后）；
- 文件关联消息（link）与重复关联；
- 同一密文跨会话缓存复用；
- `kind=file` 消息可正常发送。
"""

from __future__ import annotations

import hashlib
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


async def _create_group(
    client: AsyncClient, owner: dict[str, Any], members: list[dict[str, Any]]
) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={
            "type": "group",
            "title": "文件测试群",
            "member_ids": [m["user"]["id"] for m in members],
        },
        headers=owner["headers"],
    )
    assert response.status_code == 201, response.text
    conversation_id: str = response.json()["id"]
    return conversation_id


def _ciphertext(seed: str) -> bytes:
    return hashlib.sha256(seed.encode()).digest() * 8


async def _upload(
    client: AsyncClient,
    user: dict[str, Any],
    data: bytes,
    *,
    conversation_id: str | None = None,
    filename: str = "report.pdf",
) -> Any:
    params: dict[str, str] = {
        "filename": filename,
        "sha256": hashlib.sha256(data).hexdigest(),
        "content_type": "application/pdf",
    }
    if conversation_id is not None:
        params["conversation_id"] = conversation_id
    return await client.post(
        f"{API}/files",
        params=params,
        content=data,
        headers={"Content-Type": "application/octet-stream", **user["headers"]},
    )


def _envelope(recipients: list[str]) -> dict[str, Any]:
    return {
        "v": 1,
        "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
        "body": {"iv": "aXY=", "ct": "Y3Q="},
        "keys": {rid: {"epk": "ZXBr", "iv": "aXY=", "ct": "dw=="} for rid in recipients},
    }


@pytest.mark.integration
async def test_member_can_upload_and_download_conversation_file(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _create_group(client, alice, [bob])

    payload = _ciphertext("conv-file")
    uploaded = await _upload(client, alice, payload, conversation_id=conversation_id)
    assert uploaded.status_code == 201, uploaded.text
    body = uploaded.json()
    assert body["file"]["conversation_id"] == conversation_id
    file_id = body["file"]["id"]

    # 接收方（同为成员）可以下载密文，并拿到 sha 头做完整性校验
    downloaded = await client.get(f"{API}/files/{file_id}", headers=bob["headers"])
    assert downloaded.status_code == 200
    assert downloaded.content == payload
    assert downloaded.headers["x-robochat-file-sha256"] == hashlib.sha256(payload).hexdigest()


@pytest.mark.integration
async def test_non_member_cannot_upload_or_download(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    conversation_id = await _create_group(client, alice, [bob])

    # 非成员上传 → 403
    denied_upload = await _upload(
        client, carol, _ciphertext("denied"), conversation_id=conversation_id
    )
    assert denied_upload.status_code == 403, denied_upload.text

    # 成员上传后，非成员下载 → 403
    uploaded = await _upload(client, alice, _ciphertext("ok"), conversation_id=conversation_id)
    file_id = uploaded.json()["file"]["id"]
    denied_download = await client.get(f"{API}/files/{file_id}", headers=carol["headers"])
    assert denied_download.status_code == 403


@pytest.mark.integration
async def test_removed_member_loses_download(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _create_group(client, alice, [bob])

    uploaded = await _upload(client, alice, _ciphertext("removed"), conversation_id=conversation_id)
    file_id = uploaded.json()["file"]["id"]

    assert (await client.get(f"{API}/files/{file_id}", headers=bob["headers"])).status_code == 200

    await client.delete(
        f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
        headers=alice["headers"],
    )

    after = await client.get(f"{API}/files/{file_id}", headers=bob["headers"])
    assert after.status_code == 403, after.text


@pytest.mark.integration
async def test_uploader_loses_access_after_leaving(client: AsyncClient) -> None:
    """下载权限跟随会话成员：上传者退出后也不再能下载自己上传的会话文件。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _create_group(client, alice, [bob])

    uploaded = await _upload(client, bob, _ciphertext("bob-file"), conversation_id=conversation_id)
    file_id = uploaded.json()["file"]["id"]
    assert (await client.get(f"{API}/files/{file_id}", headers=bob["headers"])).status_code == 200

    left = await client.delete(
        f"{API}/conversations/{conversation_id}/members/{bob['user']['id']}",
        headers=bob["headers"],
    )
    assert left.status_code == 204

    after = await client.get(f"{API}/files/{file_id}", headers=bob["headers"])
    assert after.status_code == 403


@pytest.mark.integration
async def test_link_file_to_message(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _create_group(client, alice, [bob])
    recipients = [alice["user"]["id"], bob["user"]["id"]]

    uploaded = await _upload(client, alice, _ciphertext("linked"), conversation_id=conversation_id)
    file_id = uploaded.json()["file"]["id"]

    sent = await client.post(
        f"{API}/conversations/{conversation_id}/messages",
        json={"client_msg_id": "file-msg-1", "kind": "file", "content": _envelope(recipients)},
        headers=alice["headers"],
    )
    assert sent.status_code == 201, sent.text
    message_id = sent.json()["id"]

    linked = await client.post(
        f"{API}/files/{file_id}/link",
        json={"message_id": message_id},
        headers=alice["headers"],
    )
    assert linked.status_code == 200, linked.text
    assert linked.json()["message_id"] == message_id

    # 重复关联 → 422
    again = await client.post(
        f"{API}/files/{file_id}/link",
        json={"message_id": message_id},
        headers=alice["headers"],
    )
    assert again.status_code == 422

    # 别人不能关联我的文件
    other = await client.post(
        f"{API}/files/{file_id}/link",
        json={"message_id": message_id},
        headers=bob["headers"],
    )
    assert other.status_code == 403


@pytest.mark.integration
async def test_link_rejects_message_from_other_conversation(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conversation_id = await _create_group(client, alice, [bob])
    other_conversation = await _create_group(client, alice, [bob])

    uploaded = await _upload(client, alice, _ciphertext("cross"), conversation_id=conversation_id)
    file_id = uploaded.json()["file"]["id"]

    sent = await client.post(
        f"{API}/conversations/{other_conversation}/messages",
        json={"content": _envelope([alice["user"]["id"], bob["user"]["id"]])},
        headers=alice["headers"],
    )
    message_id = sent.json()["id"]

    linked = await client.post(
        f"{API}/files/{file_id}/link",
        json={"message_id": message_id},
        headers=alice["headers"],
    )
    assert linked.status_code == 422


@pytest.mark.integration
async def test_same_ciphertext_reused_across_conversations(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    conv_a = await _create_group(client, alice, [bob])
    conv_b = await _create_group(client, alice, [bob])

    payload = _ciphertext("dedup")
    first = await _upload(client, alice, payload, conversation_id=conv_a)
    second = await _upload(client, alice, payload, conversation_id=conv_b)

    assert first.status_code == 201 and second.status_code == 201
    assert first.json()["cached"] is False
    assert second.json()["cached"] is True, "同一份密文应命中内容寻址缓存"
    assert first.json()["file"]["id"] != second.json()["file"]["id"]
    assert first.json()["file"]["conversation_id"] != second.json()["file"]["conversation_id"]


@pytest.mark.integration
async def test_standalone_upload_keeps_owner_only_access(client: AsyncClient) -> None:
    """不传 conversation_id 时保持原有行为：仅上传者本人可下载。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")

    uploaded = await _upload(client, alice, _ciphertext("standalone"))
    assert uploaded.status_code == 201
    body = uploaded.json()
    assert body["file"]["conversation_id"] is None

    assert (
        await client.get(f"{API}/files/{body['file']['id']}", headers=alice["headers"])
    ).status_code == 200
    assert (
        await client.get(f"{API}/files/{body['file']['id']}", headers=bob["headers"])
    ).status_code == 404
