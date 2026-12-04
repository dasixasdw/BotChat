"""限流器单元测试（M3-OPS-1）：内存实现、策略选择与豁免。"""

from __future__ import annotations

import pytest

from app.core.config import Settings
from app.core.ratelimit import (
    DisabledRateLimiter,
    InMemoryRateLimiter,
    client_key,
    is_exempt,
    policy_for,
)


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def limiter(clock: FakeClock) -> InMemoryRateLimiter:
    return InMemoryRateLimiter(now=clock)


@pytest.mark.asyncio
async def test_allows_up_to_limit_then_blocks(
    limiter: InMemoryRateLimiter, clock: FakeClock
) -> None:
    for index in range(3):
        result = await limiter.hit("u1", limit=3, window_seconds=60)
        assert result.allowed is True
        assert result.remaining == 2 - index

    blocked = await limiter.hit("u1", limit=3, window_seconds=60)
    assert blocked.allowed is False
    assert blocked.remaining == 0
    assert blocked.retry_after_seconds >= 1


@pytest.mark.asyncio
async def test_window_slides_after_expiry(limiter: InMemoryRateLimiter, clock: FakeClock) -> None:
    for _ in range(3):
        await limiter.hit("u1", limit=3, window_seconds=60)
    assert (await limiter.hit("u1", limit=3, window_seconds=60)).allowed is False

    clock.advance(61)
    assert (await limiter.hit("u1", limit=3, window_seconds=60)).allowed is True


@pytest.mark.asyncio
async def test_keys_are_isolated(limiter: InMemoryRateLimiter) -> None:
    for _ in range(2):
        await limiter.hit("auth:u1", limit=2, window_seconds=60)
    assert (await limiter.hit("auth:u1", limit=2, window_seconds=60)).allowed is False
    # 另一个 key 不受影响
    assert (await limiter.hit("api:u1", limit=2, window_seconds=60)).allowed is True


@pytest.mark.asyncio
async def test_disabled_limiter_always_allows() -> None:
    limiter = DisabledRateLimiter()
    for _ in range(100):
        assert (await limiter.hit("u1", limit=1, window_seconds=60)).allowed is True


def test_policy_for_auth_is_stricter() -> None:
    settings = Settings(_env_file=None, rate_limit_requests=300, rate_limit_auth_requests=20)
    assert policy_for("/api/v1/auth/login", settings) == ("auth", 20, 60)
    assert policy_for("/api/v1/auth/register", settings) == ("auth", 20, 60)
    assert policy_for("/api/v1/conversations", settings) == ("api", 300, 60)


def test_exempt_paths() -> None:
    assert is_exempt("/healthz") is True
    assert is_exempt("/healthz/ready") is True
    assert is_exempt("/api/v1/docs") is True
    assert is_exempt("/api/v1/openapi.json") is True
    assert is_exempt("/api/v1/conversations") is False


def test_client_key_uses_client_ip() -> None:
    """限流标识必须按 IP：换 Authorization 头不能落进新桶（M3-OPS-5）。"""

    class _Client:
        def __init__(self, host: str) -> None:
            self.host = host

    class _Request:
        def __init__(self, host: str) -> None:
            self.headers = {"authorization": "Bearer abc"}
            self.client = _Client(host)

    key = client_key(_Request("10.0.0.1"))  # type: ignore[arg-type]
    assert key == "ip:10.0.0.1"
    assert "abc" not in key, "不得把原始 token 用作限流 key"
