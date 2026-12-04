"""审计模块（M3-OPS-2）：元数据审计日志。

管理端跨用户查询需要全局 admin 角色（架构决策），因此本模块目前只负责**写入**；
查询能力等 admin 角色落地后补。
"""

from app.modules.audit.models import AuditLog
from app.modules.audit.service import AuditService, record_audit
from app.modules.audit.subscriber import (
    register_audit_handlers,
    unregister_audit_handlers,
)

__all__ = [
    "AuditLog",
    "AuditService",
    "record_audit",
    "register_audit_handlers",
    "unregister_audit_handlers",
]
