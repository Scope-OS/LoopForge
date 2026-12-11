export interface ExecutionTargetSession {
  executionTargetLocked?: boolean | null;
  messages?: ReadonlyArray<unknown> | null;
  runId?: string | null;
  workspaceRunId?: string | null;
  ownWorkspaceRunIds?: ReadonlyArray<unknown> | null;
  parentSessionId?: string | null;
  taskId?: string | null;
}

export function executionLocked(session?: ExecutionTargetSession | null): boolean {
  return !!(
    session?.executionTargetLocked ||
    session?.messages?.length ||
    session?.runId ||
    session?.workspaceRunId ||
    session?.ownWorkspaceRunIds?.length ||
    session?.parentSessionId ||
    session?.taskId
  );
}
