"""群聊（M3-GROUP）集成测试。

覆盖 TODO M3-GROUP-4 的验收点：
- 权限矩阵：群主 / 管理员 / 普通成员能做什么、不能做什么
- 成员变更事件（``conversation.member.*`` / ``conversation.updated``）是否发布
- 成员变更后的历史可见性（被移出者失去访问；新成员能看到历史）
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


async def _create_group(
    client: AsyncClient,
    owner: dict[str, Any],
    members: list[dict[str, Any]],
    title: str = "课程设计小组",
) -> str:
    response = await client.post(
        f"{API}/conversations",
        json={
            "type": "group",
            "title": title,
            "member_ids": [m["user"]["id"] for m in members],
        },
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
async def test_group_create_and_owner_role(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")

    group = await _create_group(client, alice, [bob, carol])

    detail = await client.get(f"{API}/conversations/{group}", headers=alice["headers"])
    assert detail.status_code == 200
    body = detail.json()
    assert body["type"] == "group"
    assert body["title"] == "课程设计小组"
    assert body["my_role"] == "owner"
    assert body["announcement"] is None

    members = (
        await client.get(f"{API}/conversations/{group}/members", headers=alice["headers"])
    ).json()
    roles = {m["principal_id"]: m["role"] for m in members}
    assert roles[alice["user"]["id"]] == "owner"
    assert roles[bob["user"]["id"]] == "member"
    assert len(roles) == 3


@pytest.mark.integration
async def test_member_cannot_invite_but_admin_can(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    dave = await _register(client, "dave")
    group = await _create_group(client, alice, [bob])

    # 普通成员邀请 → 403
    denied = await client.post(
        f"{API}/conversations/{group}/members",
        json={"member_ids": [dave["user"]["id"]]},
        headers=bob["headers"],
    )
    assert denied.status_code == 403
    assert denied.json()["code"] == "FORBIDDEN"

    # 群主把 bob 提升为 admin
    promoted = await client.patch(
        f"{API}/conversations/{group}/members/{bob['user']['id']}",
        json={"role": "admin"},
        headers=alice["headers"],
    )
    assert promoted.status_code == 200, promoted.text
    assert promoted.json()["role"] == "admin"

    # admin 现在可以邀请
    invited = await client.post(
        f"{API}/conversations/{group}/members",
        json={"member_ids": [carol["user"]["id"], dave["user"]["id"]]},
        headers=bob["headers"],
    )
    assert invited.status_code == 200, invited.text

    members = (
        await client.get(f"{API}/conversations/{group}/members", headers=alice["headers"])
    ).json()
    assert len([m for m in members if m["left_at"] is None]) == 4


@pytest.mark.integration
async def test_role_change_permissions_and_guards(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    group = await _create_group(client, alice, [bob])

    # 普通成员不能改别人角色
    denied = await client.patch(
        f"{API}/conversations/{group}/members/{bob['user']['id']}",
        json={"role": "admin"},
        headers=bob["headers"],
    )
    assert denied.status_code == 403

    # 不能把角色设成 owner（只允许 admin/member）
    bad_role = await client.patch(
        f"{API}/conversations/{group}/members/{bob['user']['id']}",
        json={"role": "owner"},
        headers=alice["headers"],
    )
    assert bad_role.status_code == 422

    # 群主不能被改角色
    owner_change = await client.patch(
        f"{API}/conversations/{group}/members/{alice['user']['id']}",
        json={"role": "member"},
        headers=alice["headers"],
    )
    assert owner_change.status_code == 409

    # 调整不存在的成员 → 404
    missing = await client.patch(
        f"{API}/conversations/{group}/members/00000000-0000-0000-0000-000000000000",
        json={"role": "admin"},
        headers=alice["headers"],
    )
    assert missing.status_code == 404


@pytest.mark.integration
async def test_remove_guards_and_self_leave(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    group = await _create_group(client, alice, [bob, carol])

    # 普通成员不能踢人
    denied = await client.delete(
        f"{API}/conversations/{group}/members/{carol['user']['id']}", headers=bob["headers"]
    )
    assert denied.status_code == 403

    # 群主不能被移除
    owner_remove = await client.delete(
        f"{API}/conversations/{group}/members/{alice['user']['id']}", headers=bob["headers"]
    )
    assert owner_remove.status_code in (403, 409)

    # 群主踢人
    kicked = await client.delete(
        f"{API}/conversations/{group}/members/{carol['user']['id']}", headers=alice["headers"]
    )
    assert kicked.status_code == 204

    # 本人退群
    left = await client.delete(
        f"{API}/conversations/{group}/members/{bob['user']['id']}", headers=bob["headers"]
    )
    assert left.status_code == 204

    members = (
        await client.get(f"{API}/conversations/{group}/members", headers=alice["headers"])
    ).json()
    assert len([m for m in members if m["left_at"] is None]) == 1


@pytest.mark.integration
async def test_announcement_and_avatar_by_owner(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    group = await _create_group(client, alice, [bob])

    # 普通成员不能改群资料
    denied = await client.patch(
        f"{API}/conversations/{group}",
        json={"announcement": "今天 20:00 答辩"},
        headers=bob["headers"],
    )
    assert denied.status_code == 403

    updated = await client.patch(
        f"{API}/conversations/{group}",
        json={
            "title": "计网课设 A 组",
            "avatar_url": "https://example.com/group.png",
            "announcement": "今天 20:00 答辩，请提前 10 分钟到",
        },
        headers=alice["headers"],
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["title"] == "计网课设 A 组"
    assert body["avatar_url"] == "https://example.com/group.png"
    assert body["announcement"] == "今天 20:00 答辩，请提前 10 分钟到"

    # 列表里也能看到公告
    listing = (await client.get(f"{API}/conversations", headers=bob["headers"])).json()
    item = next(i for i in listing["items"] if i["id"] == group)
    assert item["announcement"].startswith("今天 20:00")


@pytest.mark.integration
async def test_member_change_events_published(client: AsyncClient) -> None:
    """M3-GROUP-2：成员变更与群资料变更都要发领域事件。"""
    from app.core.events import DomainEvent, get_event_bus

    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    group = await _create_group(client, alice, [bob])

    captured: list[DomainEvent] = []

    async def handler(event: DomainEvent) -> None:
        captured.append(event)

    bus = get_event_bus()
    watched = (
        "conversation.member.joined",
        "conversation.member.removed",
        "conversation.member.left",
        "conversation.member.role_changed",
        "conversation.updated",
    )
    for event_type in watched:
        bus.subscribe(event_type, handler)
    try:
        await client.post(
            f"{API}/conversations/{group}/members",
            json={"member_ids": [carol["user"]["id"]]},
            headers=alice["headers"],
        )
        await client.patch(
            f"{API}/conversations/{group}/members/{carol['user']['id']}",
            json={"role": "admin"},
            headers=alice["headers"],
        )
        await client.patch(
            f"{API}/conversations/{group}",
            json={"announcement": "群公告"},
            headers=alice["headers"],
        )
        await client.delete(
            f"{API}/conversations/{group}/members/{carol['user']['id']}", headers=alice["headers"]
        )
        await client.delete(
            f"{API}/conversations/{group}/members/{bob['user']['id']}", headers=bob["headers"]
        )
    finally:
        for event_type in watched:
            bus.unsubscribe(event_type, handler)

    seen = [event.event_type for event in captured]
    for event_type in watched:
        assert event_type in seen, f"缺少事件 {event_type}，实际: {seen}"

    joined = next(e for e in captured if e.event_type == "conversation.member.joined")
    assert joined.payload.conversation_id is not None
    assert str(joined.payload.actor_id) == alice["user"]["id"]


@pytest.mark.integration
async def test_history_visibility_after_member_change(client: AsyncClient) -> None:
    """被移出的成员失去访问；新加入的成员可以读到历史。"""
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")
    carol = await _register(client, "carol")
    dave = await _register(client, "dave")
    group = await _create_group(client, alice, [bob])

    recipients = [alice["user"]["id"], bob["user"]["id"]]
    for index in range(2):
        sent = await client.post(
            f"{API}/conversations/{group}/messages",
            json={"client_msg_id": f"g-{index}", "content": _envelope(recipients)},
            headers=alice["headers"],
        )
        assert sent.status_code == 201, sent.text

    # bob 能看到两条
    page = await client.get(f"{API}/conversations/{group}/messages", headers=bob["headers"])
    assert len(page.json()["items"]) == 2

    # 新成员 carol 入群后可以读历史
    await client.post(
        f"{API}/conversations/{group}/members",
        json={"member_ids": [carol["user"]["id"]]},
        headers=alice["headers"],
    )
    carol_page = await client.get(f"{API}/conversations/{group}/messages", headers=carol["headers"])
    assert carol_page.status_code == 200
    assert len(carol_page.json()["items"]) == 2, "群历史对新成员可见"

    # 非成员 dave 仍然 403
    dave_page = await client.get(f"{API}/conversations/{group}/messages", headers=dave["headers"])
    assert dave_page.status_code == 403

    # bob 被移出后失去访问
    await client.delete(
        f"{API}/conversations/{group}/members/{bob['user']['id']}", headers=alice["headers"]
    )
    after = await client.get(f"{API}/conversations/{group}/messages", headers=bob["headers"])
    assert after.status_code == 403
    detail = await client.get(f"{API}/conversations/{group}", headers=bob["headers"])
    assert detail.status_code == 403
