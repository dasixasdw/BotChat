"""进程内 AI Run 取消信号。

数据库中的 `cancel_requested` 供独立 Worker 轮询；同一进程内的 API/Worker
还使用轻量事件，避免每个 token 都重新查询数据库。
"""

from __future__ import annotations

import uuid

_cancelled: set[uuid.UUID] = set()


def request_cancel(run_id: uuid.UUID) -> None:
    _cancelled.add(run_id)


def is_cancel_requested(run_id: uuid.UUID) -> bool:
    return run_id in _cancelled


def clear_cancel(run_id: uuid.UUID) -> None:
    _cancelled.discard(run_id)
