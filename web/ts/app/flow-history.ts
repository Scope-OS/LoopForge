// Undo/redo for the flow designer. Snapshots hold only the graph
// (nodes/edges/preview); workflow metadata edits are not part of the history.
interface FlowHistoryRecordOptions {
  merge?: string;
}

interface FlowHistorySnapshot {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  preview?: WorkflowDefinition['preview'];
}

const flowHistory = (() => {
  const LIMIT = 50, MERGE_MS = 500;
  let undoStack: string[] = [], redoStack: string[] = [], workflowId: string | null = null, lastKey = '', lastAt = 0, version = 0;
  const snap = (wf: WorkflowDefinition): string => JSON.stringify({
    nodes: wf.nodes || [],
    edges: wf.edges || [],
    preview: wf.preview === undefined ? null : wf.preview,
  });

  function bound(): boolean {
    const id = state.workflow?.id || null;
    if (id !== workflowId) {
      undoStack = [];
      redoStack = [];
      workflowId = id;
      lastKey = '';
      lastAt = 0;
      version++;
    }
    return !!state.workflow;
  }

  function restore(raw: string): void {
    const wf = state.workflow;
    if (!wf) return;
    const s = JSON.parse(raw) as FlowHistorySnapshot;
    wf.nodes = s.nodes;
    wf.edges = s.edges;
    if (s.preview == null) delete wf.preview;
    else wf.preview = s.preview;
    if (state.selectedNode && !wf.nodes.some((n) => n.id === state.selectedNode)) state.selectedNode = null;
    state.connectFrom = null;
    state.connectCursor = null;
    renderCanvas();
    renderProperties();
    dirty();
    sync();
  }

  // Call before mutating. Records sharing a merge key within 500ms collapse
  // into one entry so a burst of keystrokes undoes as a single change.
  function record(opts: FlowHistoryRecordOptions = {}): void {
    if (!bound() || !state.workflow) return;
    const now = Date.now(), key = opts.merge || '';
    if (key && key === lastKey && now - lastAt < MERGE_MS) {
      lastAt = now;
      return;
    }
    undoStack.push(snap(state.workflow));
    if (undoStack.length > LIMIT) undoStack.shift();
    redoStack = [];
    lastKey = key;
    lastAt = now;
    version++;
    sync();
  }

  function undo(): boolean {
    if (!bound() || !state.workflow || !undoStack.length) return false;
    redoStack.push(snap(state.workflow));
    version++;
    restore(undoStack.pop()!);
    lastKey = '';
    return true;
  }

  function redo(): boolean {
    if (!bound() || !state.workflow || !redoStack.length) return false;
    undoStack.push(snap(state.workflow));
    version++;
    restore(redoStack.pop()!);
    lastKey = '';
    return true;
  }

  function clear(): void {
    undoStack = [];
    redoStack = [];
    workflowId = state.workflow?.id || null;
    lastKey = '';
    lastAt = 0;
    version++;
    sync();
  }

  function canUndo(): boolean { bound(); return undoStack.length > 0; }
  function canRedo(): boolean { bound(); return redoStack.length > 0; }

  function sync(): void {
    if (typeof document === 'undefined') return;
    const u = document.getElementById('canvasUndo') as HTMLButtonElement | null;
    const r = document.getElementById('canvasRedo') as HTMLButtonElement | null;
    if (u) u.disabled = !canUndo();
    if (r) r.disabled = !canRedo();
  }

  // Bumps on every history change; lets a toast's undo detect later edits.
  function current(): number { bound(); return version; }

  return { record, undo, redo, clear, canUndo, canRedo, sync, current, limit: LIMIT };
})();
