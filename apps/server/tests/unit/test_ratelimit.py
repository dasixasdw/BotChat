"""限流器单元测试（M3-OPS-1）：内存实现、策略选择与豁免。"""

from __future__ import annotations

import pytest

from app.core.config import Settings
from app.core.ratelimit import (
    DisabledRateLimiter,
    InMemoryRateLimiter,
    RateLimitMiddleware,
    RedisRateLimiter,
    build_limiter,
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


def test_client_key_prefers_token_hash() -> None:
    class _Request:
        def __init__(self) -> None:
            self.headers = {"authorization": "Bearer abc"}
            self.client = None

    key = client_key(_Request())  # type: ignore[arg-type]
    assert key.startswith("token:")
    assert "abc" not in key, "不得把原始 token 用作限流 key"


def test_build_limiter_prefers_redis_when_available(monkeypatch: pytest.MonkeyPatch) -> None:
    """Redis 已初始化时应选择 Redis 实现（多实例共享限流）。"""
    settings = Settings(_env_file=None, rate_limit_enabled=True)
    monkeypatch.setattr("app.core.ratelimit.get_redis", lambda: object())
    assert isinstance(build_limiter(settings), RedisRateLimiter)


def test_middleware_builds_limiter_lazily(monkeypatch: pytest.MonkeyPatch) -> None:
    """中间件不能在 create_app 阶段构建 limiter：此时 lifespan 还没 init_redis。"""
    settings = Settings(_env_file=None, rate_limit_enabled=True)
    calls: list[Settings] = []

    def fake_build(current: Settings) -> DisabledRateLimiter:
        calls.append(current)
        return DisabledRateLimiter()

    monkeypatch.setattr("app.core.ratelimit.build_limiter", fake_build)
    middleware = RateLimitMiddleware(
        lambda scope, receive, send: None,  # type: ignore[arg-type]
        settings,
    )

    assert calls == []
    assert isinstance(middleware.limiter, DisabledRateLimiter)
    assert calls == [settings]


@pytest.mark.asyncio
async def test_in_memory_bucket_count_is_capped(clock: FakeClock) -> None:
    """大量伪造 key 不能把进程内存打满。"""
    limiter = InMemoryRateLimiter(now=clock)
    for index in range(InMemoryRateLimiter.MAX_BUCKETS + 10):
        await limiter.hit(f"k-{index}", limit=1, window_seconds=60)
    assert limiter.bucket_count <= InMemoryRateLimiter.MAX_BUCKETS
