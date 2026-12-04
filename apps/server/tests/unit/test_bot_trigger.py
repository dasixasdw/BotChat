"""Bot 触发策略纯函数单元测试（should_trigger）。"""

from __future__ import annotations

import uuid

from app.modules.bots.trigger import should_trigger
from app.modules.messages import Mention

_BOT = uuid.UUID("00000000-0000-0000-0000-000000000001")
_OTHER_BOT = uuid.UUID("00000000-0000-0000-0000-000000000002")
_USER = uuid.UUID("00000000-0000-0000-0000-000000000003")


def _mention(principal_id: uuid.UUID, kind: str = "mention") -> Mention:
    return Mention(principal_type="bot", principal_id=principal_id, kind=kind)


def test_mention_strategy() -> None:
    # 普通 mention 命中 → 触发
    assert should_trigger(
        "mention", bot_id=_BOT, sender_type="user", mentions=[_mention(_BOT)]
    )
    # 提及的是别的 Bot → 不触发
    assert not should_trigger(
        "mention", bot_id=_BOT, sender_type="user", mentions=[_mention(_OTHER_BOT)]
    )
    # 无提及 → 不触发
    assert not should_trigger("mention", bot_id=_BOT, sender_type="user", mentions=[])
    # command 提及不触发 mention 策略
    assert not should_trigger(
        "mention", bot_id=_BOT, sender_type="user", mentions=[_mention(_BOT, kind="command")]
    )


def test_command_strategy() -> None:
    # command 提及命中 → 触发
    assert should_trigger(
        "command", bot_id=_BOT, sender_type="user", mentions=[_mention(_BOT, kind="command")]
    )
    # 普通 mention 不触发 command 策略
    assert not should_trigger(
        "command", bot_id=_BOT, sender_type="user", mentions=[_mention(_BOT)]
    )
    # 无提及 → 不触发
    assert not should_trigger("command", bot_id=_BOT, sender_type="user", mentions=[])


def test_all_strategy() -> None:
    # 任意用户消息触发
    assert should_trigger("all", bot_id=_BOT, sender_type="user", mentions=[])
    # Bot 消息一律不触发（防自触发/循环）
    assert not should_trigger("all", bot_id=_BOT, sender_type="bot", mentions=[])


def test_bot_sender_never_triggers_any_strategy() -> None:
    # 任何策略下，Bot 发送的消息都不触发（即使同时 @ 与 command 提及了目标 Bot）
    for strategy in ("mention", "all", "command"):
        assert not should_trigger(
            strategy,
            bot_id=_BOT,
            sender_type="bot",
            mentions=[_mention(_BOT), _mention(_BOT, kind="command")],
        )


def test_unknown_strategy_never_triggers() -> None:
    assert not should_trigger(
        "unknown", bot_id=_BOT, sender_type="user", mentions=[_mention(_BOT)]
    )


def test_mention_without_kind_defaults_to_mention() -> None:
    # 旧客户端不传 kind：Pydantic 默认 kind="mention"，按普通 mention 处理
    legacy = Mention(principal_type="bot", principal_id=_BOT)
    assert legacy.kind == "mention"
    assert should_trigger("mention", bot_id=_BOT, sender_type="user", mentions=[legacy])
    assert not should_trigger("command", bot_id=_BOT, sender_type="user", mentions=[legacy])
