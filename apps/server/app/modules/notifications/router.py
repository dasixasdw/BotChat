"""通知 HTTP 接口（M3-NOTIFY）。

- `GET /notifications/summary` 未读聚合：桌面端冷启动 / 断线重连后对齐角标与通知。
  实时变化走 WS `notification.unread` 事件（见 realtime/dispatcher.py），不需要轮询。
"""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import CurrentUserDep
from app.modules.notifications.deps import NotificationServiceDep
from app.modules.notifications.schemas import NotificationSummaryOut

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get(
    "/summary",
    response_model=NotificationSummaryOut,
    summary="未读聚合（会话角标 / 系统通知用）",
)
async def get_summary(
    user: CurrentUserDep, service: NotificationServiceDep
) -> NotificationSummaryOut:
    return await service.summary(user)
