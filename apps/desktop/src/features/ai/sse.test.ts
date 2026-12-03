import { describe, expect, it, vi } from 'vitest';

import { consumeAIEventStream } from './sse';

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
}

describe('AI SSE 解析', () => {
  it('拼接跨网络分片的 delta，并在 done 时结束', async () => {
    const onDelta = vi.fn();
    await consumeAIEventStream(
      streamResponse([
        'data: {"type":"delta","content":"你"}\n\n',
        'data: {"type":"del',
        'ta","content":"好"}\n\ndata: {"type":"done"}\n\n',
        'data: [DONE]\n\n',
      ]),
      onDelta,
    );
    expect(onDelta.mock.calls).toEqual([['你'], ['好']]);
  });

  it('服务端 error 事件转为异常', async () => {
    await expect(
      consumeAIEventStream(
        streamResponse(['data: {"type":"error","code":"PROVIDER_ERROR","message":"Key 无效"}\n\n']),
        vi.fn(),
      ),
    ).rejects.toThrow('Key 无效');
  });
});
