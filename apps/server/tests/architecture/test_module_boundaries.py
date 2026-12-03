"""模块边界守卫测试（架构约束进 CI，而不是靠自觉）。

规则：
1. modules/* 之间禁止 import 他模块的内部实现（models/repository/service 子模块），
   只能 import `app.modules.<other>`（即对方 __init__ 导出的公开接口）；
2. core/ 禁止 import modules/（基础设施不得反向依赖业务）。
"""

from __future__ import annotations

import ast
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2] / "app"
MODULES_DIR = APP_DIR / "modules"


def _iter_imports(path: Path) -> list[tuple[str, int]]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    imports: list[tuple[str, int]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            imports.append((node.module, node.lineno))
        elif isinstance(node, ast.Import):
            for alias in node.names:
                imports.append((alias.name, node.lineno))
    return imports


def _module_name(path: Path) -> str:
    relative = path.relative_to(APP_DIR)
    parts = list(relative.parts)
    if parts[-1] == "__init__.py":
        parts = parts[:-1]
    else:
        parts[-1] = parts[-1].removesuffix(".py")
    return ".".join(parts)


def test_modules_do_not_import_other_module_internals() -> None:
    violations: list[str] = []
    for module_dir in sorted(MODULES_DIR.iterdir()):
        if not module_dir.is_dir():
            continue
        own = module_dir.name
        for py_file in sorted(module_dir.rglob("*.py")):
            for imported, lineno in _iter_imports(py_file):
                if not imported.startswith("app.modules."):
                    continue
                parts = imported.split(".")
                if len(parts) < 3:
                    continue
                target = parts[2]
                if target == own:
                    continue
                if len(parts) > 3:
                    violations.append(
                        f"{_module_name(py_file)}:{lineno} 直接依赖 {imported}"
                        f"（应改为 app.modules.{target} 公开接口）"
                    )
    assert not violations, "跨模块内部依赖:\n" + "\n".join(violations)


def test_core_does_not_depend_on_modules() -> None:
    violations: list[str] = []
    core_dir = APP_DIR / "core"
    for py_file in sorted(core_dir.rglob("*.py")):
        for imported, lineno in _iter_imports(py_file):
            if imported.startswith("app.modules"):
                violations.append(f"{_module_name(py_file)}:{lineno} -> {imported}")
    assert not violations, "core 反向依赖业务模块:\n" + "\n".join(violations)


def test_models_aggregator_registers_all_core_tables() -> None:
    """所有核心表必须在 app/models.py 登记，否则迁移与测试会漏表。"""
    from app.core.db import Base
    from app.models import __all__ as exported

    assert {
        "User",
        "Credential",
        "AuthSession",
        "Conversation",
        "ConversationMember",
        "Message",
        "FileObject",
    } <= set(exported)
    assert {
        "users",
        "credentials",
        "auth_sessions",
        "conversations",
        "conversation_members",
        "messages",
        "files",
        "ai_runs",
    } <= set(Base.metadata.tables)
