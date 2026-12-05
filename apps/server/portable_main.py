"""便携式服务端入口（供 PyInstaller 打包成 Windows 单文件 exe）。

默认行为（零外部依赖）：
- 数据库：exe 同目录下的 `robochat-server.db`（SQLite + 自动建表）
- Redis：禁用（单实例降级模式）
- 监听：127.0.0.1:8000

可用命令行覆盖：
    robochat-server.exe --host 0.0.0.0 --port 8000 --db D:\\data\\robochat.db

环境变量仍按 `app.core.config.Settings` 生效（如 DATABASE_URL / JWT_SECRET / REDIS_URL）。
生产环境请使用 PostgreSQL + Alembic（见 docs/BUILD.md）。
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def _base_dir() -> Path:
    """frozen(单文件 exe) 时取 exe 所在目录，源码运行时取 apps/server。"""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="robochat-server",
        description="RoboChat 便携式服务端（默认 SQLite 零依赖模式）",
    )
    parser.add_argument("--host", default=None, help="监听地址（默认 127.0.0.1）")
    parser.add_argument("--port", type=int, default=None, help="监听端口（默认 8000）")
    parser.add_argument(
        "--db", default=None, help="SQLite 数据库文件路径（默认 exe 同目录 robochat-server.db）"
    )
    parser.add_argument("--redis-url", default=None, help="Redis 地址（默认禁用）")
    parser.add_argument(
        "--no-auto-create",
        action="store_true",
        help="关闭启动时自动建表（需要自行执行 Alembic 迁移）",
    )
    return parser


def main() -> None:
    args = _build_parser().parse_args()
    base_dir = _base_dir()

    host = args.host or os.environ.get("HOST") or "127.0.0.1"
    port = args.port or int(os.environ.get("PORT") or 8000)

    if not os.environ.get("DATABASE_URL"):
        db_path = Path(args.db).expanduser() if args.db else base_dir / "robochat-server.db"
        db_path.parent.mkdir(parents=True, exist_ok=True)
        os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{db_path.as_posix()}"
        os.environ.setdefault("AUTO_CREATE_TABLES", "true")
        os.environ.setdefault("REDIS_URL", "disabled")
        mode = f"SQLite: {db_path}"
    else:
        mode = f"DATABASE_URL: {os.environ['DATABASE_URL'][:40]}…"

    if args.redis_url:
        os.environ["REDIS_URL"] = args.redis_url
    if args.no_auto_create:
        os.environ["AUTO_CREATE_TABLES"] = "false"
    if not os.environ.get("JWT_SECRET"):
        print("[robochat-server] 警告：未设置 JWT_SECRET，将使用开发默认值（仅适合本机/内网测试）")
    if not os.environ.get("ENVIRONMENT"):
        os.environ["ENVIRONMENT"] = "dev"

    # 在设置好环境变量后再导入应用（Settings 会读取环境变量）
    import uvicorn

    from app.core.config import get_settings
    from app.main import create_app

    settings = get_settings()
    app = create_app()

    print("=" * 64)
    print(f"  RoboChat 服务端 v{settings.app_version}（便携模式）")
    print(f"  数据源:   {mode}")
    print(f"  Redis:   {settings.redis_url or '已禁用（单实例降级）'}")
    print(f"  服务地址: http://{host}:{port}")
    print(f"  API 文档: http://{host}:{port}/api/v1/docs")
    print(f"  健康检查: http://{host}:{port}/healthz")
    print("  停止: Ctrl+C   数据/日志均保存在程序所在目录")
    print("=" * 64)

    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
