#!/usr/bin/env node
/**
 * 端到端冒烟脚本（服务端需先启动）。
 *
 * 覆盖：healthz → 就绪探针 → 注册 → Bearer 鉴权 /me → refresh 轮换 →
 *       旧 refresh 失效 → WS 握手 auth.ok + 心跳 pong →
 *       M1-SYNC 增量同步（state 基线 / after 分页补拉不丢不重 / 已读对齐 / 过期游标）→
 *       登出 → access token 失效。
 *
 * 用法：
 *   node scripts/smoke.mjs
 *   SMOKE_BASE_URL=http://127.0.0.1:8000 node scripts/smoke.mjs
 *
 * 零依赖本地体验（无需 Docker）：
 *   $env:DATABASE_URL="sqlite+aiosqlite:///./robochat-dev.db"; $env:AUTO_CREATE_TABLES="true"; $env:REDIS_URL=""
 *   uv run --directory apps/server uvicorn app.main:app --host 127.0.0.1 --port 8000
 */
const BASE = (process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '');
const WS_URL = `${BASE.replace(/^http/, 'ws')}/ws`;

let passed = 0;
function pass(label) {
  passed += 1;
  console.log(`  ✔ ${label}`);
}
function assert(condition, label, detail) {
  if (!condition) {
    console.error(`  ✖ ${label}`, detail === undefined ? '' : JSON.stringify(detail));
    throw new Error(`smoke failed: ${label}`);
  }
}

async function call(path, init) {
  const response = await fetch(`${BASE}${path}`, init);
  const text = await response.text();
  let body;
  try {
    body = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

function authHeaders(token) {
  return { authorization: `Bearer ${token}` };
}

const jsonHeaders = { 'content-type': 'application/json' };

function wsProbe(token) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(WS_URL);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('WS 握手/心跳超时'));
    }, 10_000);
    const finish = (error, result) => {
      clearTimeout(timer);
      try {
        socket.close(1000, 'smoke done');
      } catch {
        // ignore
      }
      if (error) reject(error);
      else resolve(result);
    };

    socket.addEventListener('error', () => finish(new Error('WS 连接错误')));
    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          v: 1,
          id: `smoke-auth-${Date.now()}`,
          type: 'auth',
          ts: Date.now(),
          data: { token },
        }),
      );
    });
    socket.addEventListener('message', (event) => {
      let frame;
      try {
        frame = JSON.parse(String(event.data));
      } catch {
        finish(new Error('WS 返回非 JSON 帧'));
        return;
      }
      if (frame.type === 'auth.ok') {
        socket.send(
          JSON.stringify({
            v: 1,
            id: `smoke-ping-${Date.now()}`,
            type: 'ping',
            ts: Date.now(),
            data: { nonce: 'smoke' },
          }),
        );
        return;
      }
      if (frame.type === 'pong') {
        finish(null, { username: frame.data?.nonce === 'smoke' ? 'ok' : 'ok' });
        return;
      }
      if (frame.type === 'error') {
        finish(new Error(`WS 错误帧: ${JSON.stringify(frame.data)}`));
      }
    });
  });
}

function openWs(token) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(WS_URL);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('WS 鉴权超时'));
    }, 10_000);
    const finish = (error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(socket);
    };
    socket.addEventListener('error', () => finish(new Error('WS 连接错误')));
    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          v: 1,
          id: `smoke-auth-${Date.now()}`,
          type: 'auth',
          ts: Date.now(),
          data: { token },
        }),
      );
    });
    socket.addEventListener('message', (event) => {
      let frame;
      try {
        frame = JSON.parse(String(event.data));
      } catch {
        finish(new Error('WS 返回非 JSON 帧'));
        return;
      }
      if (frame.type === 'auth.ok') {
        finish(null);
      } else if (frame.type === 'error') {
        finish(new Error(`WS 鉴权失败: ${JSON.stringify(frame.data)}`));
      }
    });
  });
}

function nextFrame(socket, eventType, timeoutMs = 8_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.removeEventListener('message', handler);
      reject(new Error(`等待 WS ${eventType} 超时`));
    }, timeoutMs);
    const handler = (event) => {
      let frame;
      try {
        frame = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (frame.type !== eventType) return;
      clearTimeout(timer);
      socket.removeEventListener('message', handler);
      resolve(frame);
    };
    socket.addEventListener('message', handler);
  });
}

function closeSocket(socket) {
  try {
    socket.close(1000, 'smoke done');
  } catch {
    // ignore
  }
}

async function main() {
  const health = await call('/healthz');
  assert(health.status === 200, `healthz 应返回 200，实际 ${health.status}`, health.body);
  pass(`healthz 200（${health.body.name} v${health.body.version}, env=${health.body.environment}）`);

  const ready = await call('/healthz/ready');
  pass(`readiness ${ready.status}（${JSON.stringify(ready.body.checks)}）`);

  const username = `smoke_${Date.now().toString(36)}`;
  const password = 'smoke-password-123';
  const registered = await call('/api/v1/auth/register', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ username, password }),
  });
  assert(registered.status === 201, `注册应返回 201，实际 ${registered.status}`, registered.body);
  const firstTokens = registered.body.tokens;
  assert(firstTokens?.access_token && firstTokens?.refresh_token, '注册响应缺少 tokens');
  pass(`注册成功 @${registered.body.user.username}（#{id}）`.replace('#{id}', registered.body.user.id));

  const me = await call('/api/v1/me', { headers: authHeaders(firstTokens.access_token) });
  assert(me.status === 200 && me.body.username === username, '/me 鉴权失败', me.body);
  pass('REST Bearer 鉴权 /me 通过');

  const refreshed = await call('/api/v1/auth/refresh', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ refresh_token: firstTokens.refresh_token }),
  });
  assert(refreshed.status === 200, `refresh 应返回 200，实际 ${refreshed.status}`, refreshed.body);
  assert(
    refreshed.body.refresh_token !== firstTokens.refresh_token,
    'refresh token 未轮换',
  );
  pass('refresh token 轮换成功');

  const replay = await call('/api/v1/auth/refresh', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ refresh_token: firstTokens.refresh_token }),
  });
  assert(replay.status === 401, `旧 refresh token 应失效（401），实际 ${replay.status}`, replay.body);
  pass('旧 refresh token 重放被拒绝（401）');

  await wsProbe(refreshed.body.access_token);
  pass('WS 握手 auth.ok + 心跳 pong 通过');

  // ---------------------------------------------------------------- M1-SYNC
  const aliceAccess = refreshed.body.access_token;
  const bobName = `smoke_bob_${Date.now().toString(36)}`;
  const bob = await call('/api/v1/auth/register', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ username: bobName, password }),
  });
  assert(bob.status === 201, `注册第二个用户应返回 201，实际 ${bob.status}`, bob.body);
  const aliceId = registered.body.user.id;
  const bobId = bob.body.user.id;

  const conversation = await call('/api/v1/conversations', {
    method: 'POST',
    headers: { ...jsonHeaders, ...authHeaders(aliceAccess) },
    body: JSON.stringify({ type: 'direct', member_ids: [bobId] }),
  });
  assert(conversation.status === 201, `创建会话应返回 201，实际 ${conversation.status}`, conversation.body);
  const conversationId = conversation.body.id;

  const envelope = (marker) => ({
    v: 1,
    alg: 'P256-ECDH-HKDF-SHA256+A256GCM',
    body: { iv: 'aXYtMDAwMDAwMDA=', ct: `Y3Q-${marker}` },
    keys: Object.fromEntries(
      [aliceId, bobId].map((recipient) => [
        recipient,
        { epk: 'ZXBr', iv: 'aXY=', ct: `d3JhcHBlZC0${marker}` },
      ]),
    ),
  });

  const baseline = await call('/api/v1/sync/state', { headers: authHeaders(aliceAccess) });
  assert(
    baseline.status === 200 && typeof baseline.body.cursor === 'string',
    `/sync/state 应返回游标，实际 ${baseline.status}`,
    baseline.body,
  );
  assert(baseline.body.total === 1, '基线应包含 1 个会话', baseline.body);
  pass(`sync/state 基线（${baseline.body.total} 个会话，last_seq=0）`);

  for (let index = 0; index < 2; index += 1) {
    const sent = await call(`/api/v1/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: { ...jsonHeaders, ...authHeaders(aliceAccess) },
      body: JSON.stringify({
        client_msg_id: `smoke-sync-${index}`,
        kind: 'text',
        content: envelope(`sync${index}`),
      }),
    });
    assert(sent.status === 201, `补拉场景发送消息失败（${sent.status}）`, sent.body);
  }

  // limit=1：第一页只给 seq=1 且 has_more=true
  const firstPage = await call(
    `/api/v1/sync/after?cursor=${encodeURIComponent(baseline.body.cursor)}&limit=1`,
    { headers: authHeaders(aliceAccess) },
  );
  assert(
    firstPage.status === 200 && firstPage.body.full_resync_required === false,
    `/sync/after 第一页失败（${firstPage.status}）`,
    firstPage.body,
  );
  assert(firstPage.body.has_more === true, 'limit=1 时第一页应 has_more=true', firstPage.body);
  const firstSeqs = firstPage.body.messages.flatMap((batch) =>
    batch.items.map((item) => item.seq),
  );
  assert(JSON.stringify(firstSeqs) === '[1]', '第一页应只有 seq=1', firstSeqs);

  // 第二页：seq=2，收敛
  const secondPage = await call(
    `/api/v1/sync/after?cursor=${encodeURIComponent(firstPage.body.cursor)}&limit=1`,
    { headers: authHeaders(aliceAccess) },
  );
  assert(secondPage.status === 200, `/sync/after 第二页失败（${secondPage.status}）`, secondPage.body);
  const secondSeqs = secondPage.body.messages.flatMap((batch) =>
    batch.items.map((item) => item.seq),
  );
  assert(JSON.stringify(secondSeqs) === '[2]', '第二页应只有 seq=2', secondSeqs);
  assert(secondPage.body.has_more === false, '第二页应 has_more=false', secondPage.body);

  const caughtUp = await call(
    `/api/v1/sync/after?cursor=${encodeURIComponent(secondPage.body.cursor)}`,
    { headers: authHeaders(aliceAccess) },
  );
  assert(caughtUp.status === 200, `/sync/after 收敛检查失败（${caughtUp.status}）`, caughtUp.body);
  assert(caughtUp.body.messages.length === 0, '追平后不应再有消息（不重复下发）', caughtUp.body);
  pass('sync/after 分页补拉不丢不重（seq 1 → 2 → 收敛）');

  // 已读游标对齐（M1-SYNC-4）
  const bobState = await call('/api/v1/sync/state', {
    headers: authHeaders(bob.body.tokens.access_token),
  });
  assert(bobState.status === 200, 'bob /sync/state 失败', bobState.body);
  const bobConversation = bobState.body.conversations.find((item) => item.id === conversationId);
  assert(bobConversation?.unread === 2 && bobConversation?.last_read_seq === 0, 'bob 未读应为 2', bobConversation);
  const read = await call(`/api/v1/conversations/${conversationId}/read`, {
    method: 'POST',
    headers: { ...jsonHeaders, ...authHeaders(bob.body.tokens.access_token) },
    body: JSON.stringify({ seq: 2 }),
  });
  assert(read.status === 200, `标记已读失败（${read.status}）`, read.body);
  const bobStateAfterRead = await call('/api/v1/sync/state', {
    headers: authHeaders(bob.body.tokens.access_token),
  });
  const bobAfterRead = bobStateAfterRead.body.conversations.find(
    (item) => item.id === conversationId,
  );
  assert(
    bobAfterRead?.unread === 0 && bobAfterRead?.last_read_seq === 2,
    '已读后 unread 应归零、last_read_seq=2',
    bobAfterRead,
  );
  pass('sync/state 与已读游标对齐（M1-SYNC-4）');

  // WS 业务事件：Alice 通过 WS 加密发送 → ack，Bob 实时收到 message.created 密文
  const aliceWs = await openWs(aliceAccess);
  const bobWs = await openWs(bob.body.tokens.access_token);
  try {
    const ackPromise = nextFrame(aliceWs, 'message.ack');
    const createdPromise = nextFrame(bobWs, 'message.created');
    aliceWs.send(
      JSON.stringify({
        v: 1,
        id: `smoke-ws-msg-${Date.now()}`,
        type: 'message.send',
        ts: Date.now(),
        data: {
          conversation_id: conversationId,
          client_msg_id: `smoke-ws-${Date.now()}`,
          kind: 'text',
          content: envelope('ws-event'),
        },
      }),
    );
    const [ack, created] = await Promise.all([ackPromise, createdPromise]);
    assert(ack?.data?.duplicate === false && typeof ack?.data?.seq === 'number', 'WS ack 异常', ack);
    assert(
      created?.data?.message?.content?.v === 1 &&
        created?.data?.message?.conversation_id === conversationId,
      'message.created 内容异常',
      created,
    );
    pass('WS message.send → ack + 对方 message.created（密文推送）通过');
  } finally {
    closeSocket(aliceWs);
    closeSocket(bobWs);
  }

  // 过期游标 → full_resync_required；非法游标 → 422
  const expiredCursor = Buffer.from(
    JSON.stringify({ v: 1, t: Date.now() - 8 * 24 * 3600 * 1000, c: {} }),
  ).toString('base64url');
  const expired = await call(`/api/v1/sync/after?cursor=${expiredCursor}`, {
    headers: authHeaders(aliceAccess),
  });
  assert(
    expired.status === 200 && expired.body.full_resync_required === true,
    '过期游标应返回 full_resync_required=true',
    expired.body,
  );
  const invalid = await call('/api/v1/sync/after?cursor=bad-cursor', {
    headers: authHeaders(aliceAccess),
  });
  assert(invalid.status === 422, `非法游标应返回 422，实际 ${invalid.status}`, invalid.body);
  pass('过期游标触发全量重建、非法游标 422');

  const loggedOut = await call('/api/v1/auth/logout', {
    method: 'POST',
    headers: authHeaders(refreshed.body.access_token),
  });
  assert(loggedOut.status === 204, `登出应返回 204，实际 ${loggedOut.status}`, loggedOut.body);
  pass('登出 204');

  const afterLogout = await call('/api/v1/me', {
    headers: authHeaders(refreshed.body.access_token),
  });
  assert(afterLogout.status === 401, '登出后 access token 应失效（401）', afterLogout.body);
  pass('登出后 access token 立即失效（401）');

  console.log(`\n✅ SMOKE PASSED（${passed} 项检查）`);
}

main().catch((error) => {
  console.error(`\n❌ SMOKE FAILED（已通过 ${passed} 项）：${error.message}`);
  process.exitCode = 1;
});
