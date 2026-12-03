"""通知模块（M3-NOTIFY）：未读聚合接口 + WS `notification.unread` 事件。

对外只暴露本文件导出的名字；其他模块请 `from app.modules.notifications import ...`。
"""

from app.modules.notifications.schemas import ConversationUnreadOut, NotificationSummaryOut
from app.modules.notifications.service import NotificationService

__all__ = ["ConversationUnreadOut", "NotificationService", "NotificationSummaryOut"]
