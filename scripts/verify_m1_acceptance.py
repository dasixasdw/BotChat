"""M1 服务端验收：登录 / 权限 / 会话管理 / 消息 + 端到端加密存储。

用法（在工程根目录）：
    .\\scripts\\verify-m1-acceptance.cmd

它做什么：
1. 用 apps/server/.venv 起一个临时 FastAPI（SQLite 临时库，端口 8010，不碰开发库）
2. 跑一组真实 HTTP 断言（注册、公钥、建会话幂等、发消息、seq、幂等、分页、
   非成员 403、已读、明文被拒、撤回清空、库里搜不到明文）
3. 打印 PASS/FAIL 表格与结论，最后自动关服务、删临时库

退出码：0 = 全通过；1 = 有失败项。
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER_DIR = ROOT / "apps" / "server"
PYTHON = SERVER_DIR / ".venv" / "Scripts" / "python.exe"
PORT = 8010
BASE = f"http://127.0.0.1:{PORT}"

SECRET_TEXT = "这周的实验报告我来写"
ENVELOPE = {
    "v": 1,
    "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
    "body": {"iv": "aXYtMDAwMDAwMDA=", "ct": "Y3QtdGVzdC1jaXBoZXJ0ZXh0"},
    "keys": {},  # 运行时填入接收者
}

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, bool(ok), detail))


def api(method: str, path: str, body: object | None = None, token: str | None = None) -> tuple[int, dict]:
    """极简 HTTP 调用：返回 (状态码, JSON)；4xx/5xx 不抛异常。"""
    url = f"{BASE}{path}"
    data = None
    headers = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read().decode() or "{}"
            return response.status, json.loads(raw)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() or "{}"
        try:
            return exc.code, json.loads(raw)
        except json.JSONDecodeError:
            return exc.code, {"raw": raw}


def register(username: str) -> tuple[str, str]:
    status, payload = api(
        "POST", "/api/v1/auth/register", {"username": username, "password": "password123"}
    )
    if status != 201:
        raise SystemExit(f"注册 {username} 失败：{status} {payload}")
    return payload["user"]["id"], payload["tokens"]["access_token"]


def envelope(recipients: list[str], marker: str = "cipher") -> dict:
    env = json.loads(json.dumps(ENVELOPE))
    env["body"]["ct"] = f"Y3QtdGVzdC0{marker}"
    env["keys"] = {
        rid: {"epk": "ZXBr", "iv": "aXY=", "ct": f"d3JhcHBlZC0{marker}"} for rid in recipients
    }
    return env


def wait_ready(timeout: float = 60.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{BASE}/healthz", timeout=2) as response:
                if response.status < 500:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


def port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        return sock.connect_ex(("127.0.0.1", port)) != 0


def main() -> int:
    print("=" * 68)
    print("  RoboChat 验收：登录 / 权限 / 会话管理 / 内容管理 + 端到端加密")
    print("=" * 68)

    if not PYTHON.exists():
        print(f"[X] 找不到 Python 环境：{PYTHON}")
        print("    请先在 apps/server 下建 .venv 并安装依赖（见 README/ BUILD.md）")
        return 1

    if not port_free(PORT):
        print(f"[X] 端口 {PORT} 已被占用，请先关闭占用它的程序")
        return 1

    tmpdir = Path(tempfile.mkdtemp(prefix="robochat-verify-"))
    db_path = tmpdir / "verify.db"
    env = os.environ.copy()
    env.update(
        DATABASE_URL=f"sqlite+aiosqlite:///{db_path.as_posix()}",
        AUTO_CREATE_TABLES="true",
        REDIS_URL="disabled",
        ENVIRONMENT="dev",
        LOG_JSON="false",
        LOG_LEVEL="WARNING",
    )

    server_log = tmpdir / "server.log"
    with open(server_log, "wb") as log:
        proc = subprocess.Popen(
            [str(PYTHON), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(PORT)],
            cwd=str(SERVER_DIR),
            env=env,
            stdout=log,
            stderr=subprocess.STDOUT,
        )

    try:
        print(f"\n> 启动服务端（临时库 {db_path.name}，端口 {PORT}）…")
        if not wait_ready():
            print("[X] 服务端 60 秒内未就绪，日志如下：")
            print(server_log.read_text(encoding="utf-8", errors="replace")[-3000:])
            return 1
        print("  [OK] 服务已就绪\n")

        # ---------------------------------------------------------- 1. 注册登录
        alice_id, alice_token = register("alice")
        bob_id, bob_token = register("bob")
        carol_id, carol_token = register("carol")
        check("注册 3 个用户并自动登录", all([alice_id, bob_id, carol_id]))

        status, _ = api("GET", "/api/v1/conversations")
        check("未登录访问受保护接口返回 401", status == 401, f"HTTP {status}")

        # ---------------------------------------------------------- 2. 公钥（E2EE 前置）
        status, _ = api(
            "PUT",
            "/api/v1/me/public-key",
            {"public_key": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE" + "A" * 40, "algorithm": "P-256"},
            bob_token,
        )
        check("Bob 上报设备公钥", status == 200, f"HTTP {status}")

        status, payload = api("GET", f"/api/v1/users/{bob_id}/public-key", token=alice_token)
        check("Alice 能取到 Bob 公钥（用于加密）", status == 200 and payload.get("algorithm") == "P-256")

        # ---------------------------------------------------------- 3. 会话管理
        status, conversation = api(
            "POST", "/api/v1/conversations", {"type": "direct", "member_ids": [bob_id]}, alice_token
        )
        conversation_id = conversation.get("id", "")
        check("建立单聊", status == 201 and bool(conversation_id), f"HTTP {status}")

        status, again = api(
            "POST", "/api/v1/conversations", {"type": "direct", "member_ids": [bob_id]}, alice_token
        )
        check(
            "重复创建返回同一会话（幂等）",
            again.get("id") == conversation_id,
            f"HTTP {status}",
        )

        status, listing = api("GET", "/api/v1/conversations", token=bob_token)
        ids = [item["id"] for item in listing.get("items", [])]
        check("会话出现在对方列表里", conversation_id in ids)

        # ---------------------------------------------------------- 4. 内容管理
        recipients = [alice_id, bob_id]
        status, message = api(
            "POST",
            f"/api/v1/conversations/{conversation_id}/messages",
            {"client_msg_id": "m-1", "kind": "text", "content": envelope(recipients, "1")},
            alice_token,
        )
        check("发送加密消息，seq 从 1 开始", status == 201 and message.get("seq") == 1, f"HTTP {status}")

        status, duplicate = api(
            "POST",
            f"/api/v1/conversations/{conversation_id}/messages",
            {"client_msg_id": "m-1", "kind": "text", "content": envelope(recipients, "1")},
            alice_token,
        )
        check(
            "同一 client_msg_id 重复发送只入库一次",
            duplicate.get("id") == message.get("id") and duplicate.get("seq") == 1,
        )

        status, second = api(
            "POST",
            f"/api/v1/conversations/{conversation_id}/messages",
            {"client_msg_id": "m-2", "kind": "text", "content": envelope(recipients, "2")},
            alice_token,
        )
        check("第 2 条消息 seq = 2（连续不跳号）", second.get("seq") == 2)

        status, page = api(
            "GET", f"/api/v1/conversations/{conversation_id}/messages", token=bob_token
        )
        items = page.get("items", [])
        check("Bob 能拉到 2 条消息", status == 200 and len(items) == 2, f"{len(items)} 条")

        stored = items[0]["content"] if items else {}
        check(
            "服务端原样保存密文信封（不是明文）",
            stored.get("body", {}).get("ct", "").startswith("Y3QtdGVzdC0")
            and "text" not in stored,
            json.dumps(stored, ensure_ascii=False)[:60],
        )

        status, _ = api(
            "POST",
            f"/api/v1/conversations/{conversation_id}/messages",
            {"kind": "text", "content": {"text": SECRET_TEXT}},
            alice_token,
        )
        check("明文 content 被拒绝（422）", status == 422, f"HTTP {status}")

        # ---------------------------------------------------------- 5. 权限
        status, _ = api("GET", f"/api/v1/conversations/{conversation_id}", token=carol_token)
        check("非成员访问会话返回 403", status == 403, f"HTTP {status}")

        status, _ = api(
            "POST",
            f"/api/v1/conversations/{conversation_id}/messages",
            {"kind": "text", "content": envelope(recipients)},
            carol_token,
        )
        check("非成员发消息返回 403", status == 403, f"HTTP {status}")

        # ---------------------------------------------------------- 6. 已读
        status, read_state = api(
            "POST", f"/api/v1/conversations/{conversation_id}/read", {"seq": 2}, bob_token
        )
        check(
            "已读游标推进后未读归零",
            status == 200 and read_state.get("last_read_seq") == 2 and read_state.get("unread") == 0,
            f"unread={read_state.get('unread')}",
        )

        # ---------------------------------------------------------- 7. 撤回
        message_id = message.get("id", "")
        status, recalled = api("POST", f"/api/v1/messages/{message_id}/recall", None, alice_token)
        check(
            "撤回后 status=recalled 且正文清空",
            status == 200 and recalled.get("status") == "recalled" and recalled.get("content") == {},
        )

        # ---------------------------------------------------------- 8. 落盘检查
        time.sleep(0.5)
        blob = db_path.read_bytes() if db_path.exists() else b""
        check(
            "数据库文件里搜不到明文（E2EE 生效）",
            SECRET_TEXT.encode() not in blob and b"Y3QtdGVzdC0" in blob,
            f"库大小 {len(blob) // 1024} KB",
        )

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(tmpdir, ignore_errors=True)

    # -------------------------------------------------------------- 报告
    print("=" * 68)
    passed = sum(1 for _, ok, _ in results if ok)
    for name, ok, detail in results:
        mark = "PASS" if ok else "FAIL"
        line = f"  [{mark}] {name}"
        if detail and not ok:
            line += f"   ← {detail}"
        print(line)
    print("-" * 68)
    print(f"  结果：{passed}/{len(results)} 通过")
    if passed == len(results):
        print("  结论：登录、权限、会话管理、内容管理、端到端加密存储 全部符合预期 ✅")
    else:
        print("  结论：有失败项，请把上面的输出发给开发者 ❌")
    print("=" * 68)
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
