export interface NodeEventSource {
  adapter?: string;
  protocol?: string;
}

export interface NodeEventTool {
  callId?: string;
  name?: string;
  operation?: string;
  command?: string;
  success?: boolean;
}

export interface NodeEventAttributes {
  artifactId?: string;
  tool?: string;
}

export interface NodeEventContext {
  attempt?: number;
}

export interface NodeConversationEvent {
  id?: string;
  sequence?: number;
  category: string;
  name?: string;
  message?: string;
  timestamp?: string;
  startedAt?: string;
  request?: string;
  phase?: string;
  level?: string;
  source?: NodeEventSource;
  tool?: NodeEventTool;
  attributes?: NodeEventAttributes;
  context?: NodeEventContext;
}

export interface NodeArtifact {
  id: string;
  nodeId?: string;
  name?: string;
  path?: string;
  attempt?: number;
}

export interface NodeConversationNode {
  nodeId?: string;
  output?: string | null;
}

export interface NodeConversationOptions {
  hasMore?: boolean;
}

export interface NodeArtifactItem<A extends NodeArtifact = NodeArtifact> {
  type: "artifact";
  artifact: A;
  key: string;
}

export interface NodeReplyItem {
  type: "reply";
  message: string;
  at?: string;
  key: string;
}

export interface NodeActivityItem {
  type: "activity";
  event: NodeConversationEvent;
  key: string;
}

export type NodeConversationItem<A extends NodeArtifact = NodeArtifact> =
  | NodeArtifactItem<A>
  | NodeReplyItem
  | NodeActivityItem;

export interface NodeThinkingStep {
  id: string;
  kind: "thinking";
  text?: string;
  finishedAt?: string;
}

export interface NodeToolStep {
  id: string;
  kind: "tool";
  tool: string;
  detail: string;
  output?: string;
  startedAt?: string;
  finishedAt?: string | null;
  failed: boolean;
}

export type NodeActivityStep = NodeThinkingStep | NodeToolStep;

export interface NodeActivityTraceItem {
  type: "trace";
  key: string;
  steps: NodeActivityStep[];
  startedAt?: string;
  finishedAt?: string;
  live?: boolean;
}

interface BuildingTraceItem extends NodeActivityTraceItem {
  events?: NodeConversationEvent[];
}

export type GroupedNodeItem<A extends NodeArtifact = NodeArtifact> =
  | NodeArtifactItem<A>
  | NodeReplyItem
  | NodeActivityTraceItem;

export interface GroupNodeActivityOptions {
  live?: boolean;
}

const STREAM_ADAPTERS = new Set(["anthropic-stream-v1", "codex-jsonl-v1"]);

export function nodeConversationItems<A extends NodeArtifact = NodeArtifact>(
  events: ReadonlyArray<NodeConversationEvent>,
  artifacts: ReadonlyArray<A>,
  node: NodeConversationNode,
  { hasMore = false }: NodeConversationOptions = {},
): NodeConversationItem<A>[] {
  const files = artifacts.filter((a) => a.nodeId === node.nodeId);
  const used = new Set<string>();
  const items: NodeConversationItem<A>[] = [];
  const calls = new Map<string, NodeActivityItem>();
  let finalOutput = false;
  for (const event of events) {
    if (event.category === "artifact" && event.name === "artifact.published") {
      const id = event.attributes?.artifactId;
      const candidates = id
        ? files.filter((a) => a.id === id)
        : files.filter(
            (a) =>
              (a.name === event.message || a.path === event.message) &&
              (!event.context?.attempt || a.attempt === event.context.attempt),
          );
      if (candidates.length === 1 && !used.has(candidates[0].id)) {
        used.add(candidates[0].id);
        items.push({
          type: "artifact",
          artifact: candidates[0],
          key: `artifact-${candidates[0].id}`,
        });
      }
    } else if (event.category === "output" && event.message) {
      // Render agent replies in place, not as a second collapsed tool row.
      const same = event.message.trim() === node.output?.trim();
      if (!same || !finalOutput)
        items.push({
          type: "reply",
          message: event.message,
          at: event.timestamp,
          key: `reply-${event.sequence}`,
        });
      if (same) finalOutput = true;
    } else if (
      ["tool", "reasoning", "verification"].includes(event.category) &&
      event.message
    ) {
      // The hooks/metrics channels duplicate the executor's real tool calls.
      if (
        (event.source?.adapter === "agent-hooks-v1" ||
          event.source?.protocol === "otlp") &&
        event.category === "tool"
      ) {
        if (
          events.some(
            (e) =>
              e.category === "tool" &&
              STREAM_ADAPTERS.has(e.source?.adapter ?? "") &&
              e.tool?.callId,
          )
        )
          continue;
      }
      const call = event.category === "tool" ? event.tool?.callId : undefined;
      const existing = call ? calls.get(call) : undefined;
      if (existing) {
        const previous = existing.event;
        existing.event = {
          ...previous,
          ...event,
          tool: { ...previous.tool, ...event.tool },
          request: previous.request || previous.message,
          startedAt: previous.startedAt || previous.timestamp,
        };
      } else {
        const item: NodeActivityItem = {
          type: "activity",
          event,
          key: `event-${event.id || event.sequence}`,
        };
        items.push(item);
        if (call) calls.set(call, item);
      }
    }
  }
  if (node.output && !finalOutput && !hasMore)
    items.push({ type: "reply", message: node.output, key: "final-reply" });
  // Legacy runs without publication events still expose their files after the
  // saved reply; never infer a publication position from another node's name.
  for (const artifact of files)
    if (!hasMore && !used.has(artifact.id))
      items.push({
        type: "artifact",
        artifact,
        key: `artifact-${artifact.id}`,
      });
  return items;
}

function isToolCompletion(result: string, name: string): boolean {
  // Older Codex runs store the entire shell command in the tool name.
  return (
    result.length >= name.length &&
    /^\s*(?:完成|done)?$/i.test(result.slice(name.length)) &&
    result.slice(0, name.length).toLowerCase() === name.toLowerCase()
  );
}

// Adapt one executor event to the chatbot's activity step so LOOP nodes share
// the Codex-style rows ("已运行 pwd", "已读取 SKILL.md", "已思考 …").
export function nodeActivityStep(event: NodeConversationEvent): NodeActivityStep {
  const id = `event-${event.id || event.sequence}`;
  const failed = event.tool?.success === false || event.level === "error";
  if (event.category === "reasoning")
    return { id, kind: "thinking", text: event.message, finishedAt: event.timestamp };
  if (event.category === "verification")
    return {
      id,
      kind: "tool",
      tool: "verification",
      detail: event.message || "",
      startedAt: event.timestamp,
      finishedAt: event.timestamp,
      failed,
    };
  const name =
    event.tool?.name || event.attributes?.tool || (event.message || "").split(/\s/)[0];
  const shellCommand = event.tool?.operation === "command_execution";
  const legacyCommand =
    shellCommand && !event.tool?.command && name !== "Shell" ? name : "";
  const call = (event.request || event.message || "").trim();
  const detail = call.startsWith(name) ? call.slice(name.length).trim() : call;
  const done = event.phase
    ? event.phase === "finish"
    : !!event.request || event.tool?.operation === "tool.result";
  const result = done ? (event.message || "").trim() : "";
  // The expanded history API may clip a legacy completion inside the echoed command.
  const clippedEcho =
    result.length > 1 && result.endsWith("…") && legacyCommand.startsWith(result.slice(0, -1));
  return {
    id,
    kind: "tool",
    tool: shellCommand ? "Shell" : name,
    detail: event.tool?.command || legacyCommand || detail,
    output: clippedEcho || isToolCompletion(result, name) ? "" : result,
    startedAt: event.startedAt || event.timestamp,
    finishedAt: done ? event.timestamp : null,
    failed,
  };
}

// Fold consecutive executor activity between replies into one trace, like a
// Codex turn. Only the trailing trace of a running node stays live.
export function groupNodeActivity<A extends NodeArtifact = NodeArtifact>(
  items: ReadonlyArray<NodeConversationItem<A>>,
  { live = false }: GroupNodeActivityOptions = {},
): GroupedNodeItem<A>[] {
  const out: Array<NodeArtifactItem<A> | NodeReplyItem | BuildingTraceItem> = [];
  for (const item of items) {
    if (item.type !== "activity") {
      out.push(item);
      continue;
    }
    const lastOut = out.at(-1);
    let trace: BuildingTraceItem;
    if (lastOut?.type === "trace") {
      trace = lastOut;
    } else {
      trace = { type: "trace", key: `trace-${item.key}`, steps: [], events: [] };
      out.push(trace);
    }
    trace.steps.push(nodeActivityStep(item.event));
    trace.events?.push(item.event);
  }
  out.forEach((item, index) => {
    if (item.type !== "trace" || !item.events?.length) return;
    const first = item.events[0];
    const last = item.events[item.events.length - 1];
    const next = out[index + 1];
    item.startedAt = first.startedAt || first.timestamp;
    item.finishedAt = (next?.type === "reply" ? next.at : undefined) || last.timestamp;
    item.live = live && index === out.length - 1;
    delete item.events;
  });
  return out;
}
