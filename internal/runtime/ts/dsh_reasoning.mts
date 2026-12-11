// Headless --json publishes committed messages. The live frame feed also
// carries provider reasoning while the attempt is still running.
interface DshStreamEndFrame {
  type: 'end';
  attemptId?: string;
  outcome: {
    kind?: string;
    eventType?: string;
  };
}

interface DshStreamChunkFrame {
  type: 'chunk';
  attemptId?: string;
  chunk: {
    type?: string;
    index?: number;
    text: string;
  };
}

type DshStreamFrame = DshStreamEndFrame | DshStreamChunkFrame | { type: string };

interface DshAssistantStreamEvent {
  agent: {
    id: string;
    session: {
      header: {
        origin?: string;
      };
    };
  };
  frame: DshStreamFrame;
}

interface DshReasoningContext {
  on(event: 'agent/assistant-stream', listener: (ev: DshAssistantStreamEvent) => void): void;
}

export function apply(ctx: DshReasoningContext): void {
  let sessionId: string | undefined;
  let block: string | undefined;
  let attemptId: string | undefined;
  let text = '';
  let lastWrite = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!text) return;
    process.stdout.write(JSON.stringify({ type: 'thinking_delta', sessionId, block, text }) + '\n');
    text = '';
    lastWrite = Date.now();
  }

  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (agent.session.header.origin === 'subagent') return;
    if (frame.type === 'end') {
      const endFrame = frame as DshStreamEndFrame;
      if (endFrame.attemptId === attemptId && agent.id === sessionId) {
        // The live feed is append-only. Identify fragments of a request that
        // never became an assistant message before another request can start.
        if (endFrame.outcome.kind === 'abandoned' || endFrame.outcome.eventType === 'assistant/attempt') {
          text += '\n\n[此尝试未完成，以上思考未用于最终回复。]\n\n';
        }
        flush();
        attemptId = undefined;
        block = undefined;
        return;
      }
    }
    if (frame.type !== 'chunk' || (frame as DshStreamChunkFrame).chunk.type !== 'reasoning-delta') {
      flush();
      return;
    }
    const chunkFrame = frame as DshStreamChunkFrame;
    const key = chunkFrame.attemptId + '/' + chunkFrame.chunk.index;
    if (key !== block) {
      flush();
      sessionId = agent.id;
      attemptId = chunkFrame.attemptId;
      block = key;
      lastWrite = -Infinity;
    }
    text += chunkFrame.chunk.text;
    // Send the first delta immediately and coalesce fast tokens into updates.
    const remaining = 80 - (Date.now() - lastWrite);
    if (remaining <= 0) flush();
    else if (timer === undefined) timer = setTimeout(flush, remaining);
  });
}
