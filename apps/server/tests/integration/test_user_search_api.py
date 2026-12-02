"""用户搜索 / 公开资料接口测试（M1-UI 前置：新建会话、成员展示）。"""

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


@pytest.mark.integration
async def test_search_users_by_username(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    await _register(client, "bob_search")
    carol = await _register(client, "carol_search")

    response = await client.get(
        f"{API}/users/search", params={"q": "search"}, headers=alice["headers"]
    )
    assert response.status_code == 200, response.text
    usernames = {item["username"] for item in response.json()}
    assert usernames == {"bob_search", "carol_search"}, "应命中两个用户且排除自己"
    first = response.json()[0]
    assert "public_key" not in first and "password" not in first

    limited = await client.get(
        f"{API}/users/search", params={"q": "search", "limit": 1}, headers=carol["headers"]
    )
    assert limited.status_code == 200
    assert len(limited.json()) == 1

    anonymous = await client.get(f"{API}/users/search", params={"q": "search"})
    assert anonymous.status_code == 401

    # 空关键字不合法
    empty = await client.get(f"{API}/users/search", params={"q": ""}, headers=alice["headers"])
    assert empty.status_code == 422


@pytest.mark.integration
async def test_get_user_public_profile_and_batch(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob_profile")

    single = await client.get(f"{API}/users/{bob['user']['id']}", headers=alice["headers"])
    assert single.status_code == 200, single.text
    assert single.json()["username"] == "bob_profile"
    assert single.json()["display_name"] == "bob_profile"

    missing = await client.get(
        f"{API}/users/00000000-0000-0000-0000-000000000000", headers=alice["headers"]
    )
    assert missing.status_code == 404

    batch = await client.post(
        f"{API}/users/batch",
        json={"user_ids": [bob["user"]["id"], alice["user"]["id"]]},
        headers=alice["headers"],
    )
    assert batch.status_code == 200, batch.text
    assert {item["username"] for item in batch.json()} == {"bob_profile", "alice"}

    # 未知 ID 被忽略，不报错（UI 批量展示容错）
    partial = await client.post(
        f"{API}/users/batch",
        json={
            "user_ids": [bob["user"]["id"], "00000000-0000-0000-0000-000000000000"],
        },
        headers=alice["headers"],
    )
    assert partial.status_code == 200
    assert [item["username"] for item in partial.json()] == ["bob_profile"]

    anonymous = await client.get(f"{API}/users/{bob['user']['id']}")
    assert anonymous.status_code == 401
