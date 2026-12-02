"""E2EE 公钥分发接口测试。

服务端只保存**公钥**；私钥永远留在客户端本地（IndexedDB / 系统钥匙串）。
这是"服务器不保留通信明文"的前置条件：别人要给你发加密消息，先取你的公钥。
"""

from __future__ import annotations

import json
from typing import Any

import pytest
from httpx import AsyncClient

API = "/api/v1"

PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE" + "A" * 40


async def _register(client: AsyncClient, username: str) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/register", json={"username": username, "password": "password123"}
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    payload["headers"] = {"Authorization": f"Bearer {payload['tokens']['access_token']}"}
    return payload


@pytest.mark.integration
async def test_upload_and_fetch_public_key(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    bob = await _register(client, "bob")

    # 未上报前查询 → 404
    missing = await client.get(
        f"{API}/users/{bob['user']['id']}/public-key", headers=alice["headers"]
    )
    assert missing.status_code == 404

    uploaded = await client.put(
        f"{API}/me/public-key",
        json={"public_key": PUBLIC_KEY, "algorithm": "P-256"},
        headers=bob["headers"],
    )
    assert uploaded.status_code == 200, uploaded.text
    assert uploaded.json()["public_key"] == PUBLIC_KEY
    assert uploaded.json()["algorithm"] == "P-256"

    # 别人可以取到，用于加密
    fetched = await client.get(
        f"{API}/users/{bob['user']['id']}/public-key", headers=alice["headers"]
    )
    assert fetched.status_code == 200
    assert fetched.json()["public_key"] == PUBLIC_KEY

    # 未登录不能查
    anonymous = await client.get(f"{API}/users/{bob['user']['id']}/public-key")
    assert anonymous.status_code == 401


@pytest.mark.integration
async def test_public_key_can_be_rotated(client: AsyncClient) -> None:
    alice = await _register(client, "alice")
    first = PUBLIC_KEY
    second = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE" + "B" * 40

    for value in (first, second):
        response = await client.put(
            f"{API}/me/public-key",
            json={"public_key": value, "algorithm": "P-256"},
            headers=alice["headers"],
        )
        assert response.status_code == 200

    fetched = await client.get(
        f"{API}/users/{alice['user']['id']}/public-key", headers=alice["headers"]
    )
    assert fetched.json()["public_key"] == second, "重新上报应覆盖旧公钥（换设备场景）"


@pytest.mark.integration
async def test_multi_algorithm_public_key_bundle(client: AsyncClient) -> None:
    """多算法（ML-KEM + PolarLAC）公钥包应能上报并原样分发。"""
    alice = await _register(client, "alice")
    bundle = {
        "v": 1,
        "keys": {
            "ml-kem-768": "A" * 1600,
            "ml-kem-1024": "B" * 2100,
            "polar-lac-256": "C" * 1400,
        },
    }
    serialized = json.dumps(bundle)

    response = await client.put(
        f"{API}/me/public-key",
        json={"public_key": serialized, "algorithm": "MULTI"},
        headers=alice["headers"],
    )
    assert response.status_code == 200, response.text
    assert response.json()["algorithm"] == "MULTI"
    assert json.loads(response.json()["public_key"]) == bundle
