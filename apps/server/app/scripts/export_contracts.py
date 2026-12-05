"""导出跨端契约（唯一事实源 → 可审阅产物）。

产物：
- contracts/openapi.json      REST 接口契约（前端生成 api-client 类型）
- contracts/ws-events.v1.json WebSocket 事件 JSON Schema（前端生成 zod 校验器）

用法：
    uv run --directory apps/server python -m app.scripts.export_contracts
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.main import create_app
from app.modules.realtime.schemas import build_ws_contract

# app/scripts/export_contracts.py -> app -> server -> apps -> <repo root>
REPO_ROOT = Path(__file__).resolve().parents[4]
DEFAULT_OUT_DIR = REPO_ROOT / "contracts"


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",  # 固定 LF：Windows/Linux 生成结果一致（CI 逐字节校验）
    )


def export_contracts(out_dir: Path = DEFAULT_OUT_DIR) -> list[Path]:
    """生成契约文件并返回路径列表（幂等，供 CI 漂移检查复用）。"""
    settings = Settings(
        _env_file=None,  # 契约导出不读取本机 .env，保证可重现
        environment="test",
        log_json=False,
        database_url="sqlite+aiosqlite:///:memory:",
        redis_url=None,
    )
    app = create_app(settings)

    out_dir.mkdir(parents=True, exist_ok=True)
    openapi_path = out_dir / "openapi.json"
    ws_path = out_dir / "ws-events.v1.json"

    _write_json(openapi_path, app.openapi())
    _write_json(ws_path, build_ws_contract())
    return [openapi_path, ws_path]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="导出 RoboChat 跨端契约")
    parser.add_argument(
        "--out",
        type=Path,
        default=DEFAULT_OUT_DIR,
        help=f"输出目录（默认 {DEFAULT_OUT_DIR}）",
    )
    args = parser.parse_args(argv)
    for path in export_contracts(args.out):
        try:
            relative = path.relative_to(REPO_ROOT)
        except ValueError:
            relative = path
        print(f"generated {relative}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
