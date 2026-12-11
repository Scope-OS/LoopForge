import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { api } from "./api";

export interface ExecutionMachineLike {
  id: string;
  name?: string;
  supportsConversation?: boolean;
  canUseInConversation?: boolean;
  [key: string]: unknown;
}

export interface ExecutionCloudPoolLike {
  [key: string]: unknown;
}

export interface ExecutionTargetDraftLike {
  pool?: string;
  runnerId?: string;
}

export interface DefaultRunnerResponse {
  runnerId?: string;
  cloudPool?: ExecutionCloudPoolLike | null;
}

interface LoadedMachinesState {
  scope: string;
  machines: ExecutionMachineLike[];
  availableMachines: ExecutionMachineLike[];
  suggestedRunner: string;
  cloudPool: ExecutionCloudPoolLike | null;
}

export interface UseExecutionMachinesResult {
  machines: ExecutionMachineLike[];
  availableMachines: ExecutionMachineLike[];
  defaultRunnerId: string;
  cloudPool: ExecutionCloudPoolLike | null;
  machinesReady: boolean;
  machineError: string;
  machineSaving: boolean;
  machineSavingRef: MutableRefObject<boolean>;
  selectMachine: (runnerId: string) => Promise<boolean>;
  refreshMachines: (force?: unknown) => Promise<void>;
  resetMachine: () => void;
}

// Machine selection belongs to the local draft until its first turn starts.
export function useExecutionMachines(
  userId: string | number | null | undefined,
  busy: boolean,
  readOnly: boolean,
  onError: (message: string) => void,
  bindMachine: (runnerId: string) => Promise<DefaultRunnerResponse>,
  draftTarget: ExecutionTargetDraftLike | null | undefined = null,
  projectId = "",
): UseExecutionMachinesResult {
  const [loaded, setLoaded] = useState<LoadedMachinesState | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const scope = `${userId ?? ""}/${projectId}`;
  const machinesReady = loaded?.scope === scope;
  const machines = machinesReady ? loaded.machines : [];
  const availableMachines = machinesReady ? loaded.availableMachines : [];
  const cloudPool = machinesReady ? loaded.cloudPool : null;
  let defaultRunnerId = "";
  if (machinesReady) {
    if (chosen !== null) defaultRunnerId = chosen;
    else if (draftTarget?.pool === "runner" && availableMachines.some((row) => row.id === draftTarget.runnerId))
      defaultRunnerId = draftTarget.runnerId || "";
    else if (draftTarget?.pool !== "cloud") defaultRunnerId = loaded.suggestedRunner;
  }
  const [machineError, setMachineError] = useState("");
  const [machineSaving, setMachineSaving] = useState(false);
  const machineSavingRef = useRef(false);
  const revision = useRef(0);
  const resetMachine = useCallback(() => setChosen(null), []);

  const refreshMachines = useCallback(async (force?: unknown): Promise<void> => {
    if (!userId || (machineSavingRef.current && force !== true)) return;
    const request = ++revision.current;
    const projectQuery = projectId ? `projectId=${encodeURIComponent(projectId)}` : "";
    const defaultQuery = projectQuery ? `${projectQuery}&conversation=1` : "conversation=1";
    try {
      const [rows, selected] = await Promise.all([
        api<ExecutionMachineLike[]>(`/api/runners?${projectQuery || "mine=1"}`),
        api<DefaultRunnerResponse>(`/api/runners/default?${defaultQuery}`),
      ]);
      if (request !== revision.current) return;
      const machineRows: ReadonlyArray<ExecutionMachineLike> = Array.isArray(rows) ? rows : [];
      const available = machineRows.filter((row) =>
        row.supportsConversation !== false && (!projectId || row.canUseInConversation),
      );
      const hasMachine = (id?: string): boolean => Boolean(id && available.some((row) => row.id === id));
      setChosen((current) => current && !hasMachine(current) ? null : current);
      setLoaded({
        scope,
        machines: [...machineRows],
        availableMachines: available,
        suggestedRunner: hasMachine(selected.runnerId) ? (selected.runnerId || "") : "",
        cloudPool: selected.cloudPool || null,
      });
      setMachineError("");
    } catch (e) {
      if (request === revision.current)
        setMachineError(e instanceof Error ? e.message : String(e));
    }
  }, [projectId, scope, userId]);

  useEffect(() => {
    setLoaded(null);
    resetMachine();
    setMachineError("");
    void refreshMachines(true);
    window.addEventListener("focus", refreshMachines);
    const returnedToChat = (event: MessageEvent): void => {
      if (
        event.source === window.parent &&
        event.origin === location.origin &&
        event.data &&
        typeof event.data === "object" &&
        (event.data as { type?: unknown }).type === "agentflow-environments-changed"
      )
        void refreshMachines();
    };
    window.addEventListener("message", returnedToChat);
    return () => {
      ++revision.current;
      window.removeEventListener("focus", refreshMachines);
      window.removeEventListener("message", returnedToChat);
    };
  }, [refreshMachines, resetMachine]);

  async function selectMachine(runnerId: string): Promise<boolean> {
    if (
      !userId ||
      busy ||
      readOnly ||
      !machinesReady ||
      machineSavingRef.current ||
      (runnerId && !availableMachines.some((row) => row.id === runnerId))
    )
      return false;
    machineSavingRef.current = true;
    setMachineSaving(true);
    const request = ++revision.current;
    onError("");
    try {
      const selected = await bindMachine(runnerId);
      if (request !== revision.current) return false;
      setChosen(selected.runnerId || "");
      setMachineError("");
      return true;
    } catch (e) {
      if (request === revision.current)
        onError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      machineSavingRef.current = false;
      setMachineSaving(false);
    }
  }

  return {
    machines,
    availableMachines,
    defaultRunnerId,
    cloudPool,
    machinesReady,
    machineError,
    machineSaving,
    machineSavingRef,
    selectMachine,
    refreshMachines,
    resetMachine,
  };
}
