/** 解析后端 `/api/v1/ai/chat` 返回的 SSE 事件。 */

export type AIStreamEvent =
  | { type: 'delta'; content: string }
  | { type: 'done' }
  | { type: 'error'; code?: string; message: string };

function parseEvent(block: string): AIStreamEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  if (data.length === 0 || data === '[DONE]') return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (parsed === null || typeof parsed !== 'object') return null;
    const event = parsed as Record<string, unknown>;
    if (event.type === 'delta' && typeof event.content === 'string') {
      return { type: 'delta', content: event.content };
    }
    if (event.type === 'done') return { type: 'done' };
    if (event.type === 'error') {
      return {
        type: 'error',
        code: typeof event.code === 'string' ? event.code : undefined,
        message: typeof event.message === 'string' ? event.message : 'AI 流式响应失败',
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** 持续消费响应体；遇到 error 事件时抛出，收到 done 时正常结束。 */
export async function consumeAIEventStream(
  response: Response,
  onDelta: (content: string) => void,
): Promise<void> {
  if (response.body === null) throw new Error('AI 服务未返回流式响应');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const normalized = buffer.replace(/\r\n/g, '\n');
      const blocks = normalized.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const event = parseEvent(block);
        if (event === null) continue;
        if (event.type === 'delta') onDelta(event.content);
        if (event.type === 'done') return;
        if (event.type === 'error') throw new Error(event.message);
      }
      if (done) break;
    }

    const tail = parseEvent(buffer);
    if (tail?.type === 'delta') onDelta(tail.content);
    if (tail?.type === 'error') throw new Error(tail.message);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
