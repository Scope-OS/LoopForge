import React, { useEffect, useRef, useState } from "react";
import { SelectMenu } from "./ui";
import HarnessIcon from "./HarnessIcon";
import { displayCopy, isEnglishUI, uiText } from "./display-copy.js";
import "./sandbox-picker.css";

export interface SandboxProfileLike {
  id: string;
  name?: string;
  driver?: string;
  projectId?: string;
  shared?: boolean;
}

export interface SandboxProjectLike {
  id: string;
}

export interface SandboxOption {
  value: string;
  label: string;
  kind?: "docker" | "native";
  disabled?: boolean;
}

export interface SandboxPickerChatLike {
  projectId?: string;
  busy?: boolean;
  sandboxBusy?: boolean;
  readOnly?: boolean;
  sandboxLocked?: boolean;
  workspaceSandbox?: SandboxProfileLike | null;
  projects: SandboxProjectLike[];
  sandboxes: SandboxProfileLike[];
  sandboxProfileId?: string;
  selectSandbox: (id: string) => unknown;
}

export interface SandboxPickerProps {
  chat: SandboxPickerChatLike;
  onCreate?: () => void;
}

const SANDBOX_KINDS: Array<"docker" | "native"> = ["docker", "native"];
const SANDBOX_KIND_LABELS: Record<"docker" | "native", string> = {
  docker: "Docker",
  native: "系统轻量隔离",
};

export function sandboxDriverPresentation(driver?: string | null): {
  label: string;
  icon: string;
} {
  if (driver === "" || driver === "docker") return { label: SANDBOX_KIND_LABELS.docker, icon: "sandbox-container" };
  if (driver && ["native", "seatbelt", "bwrap"].includes(driver))
    return { label: SANDBOX_KIND_LABELS.native, icon: "sandbox-shield" };
  return { label: driver || "未知类型", icon: "terminal" };
}

function sandboxKind(sandbox: SandboxProfileLike): "docker" | "native" {
  return !sandbox.driver || sandbox.driver === "docker" ? "docker" : "native";
}

function sandboxDisplayName(sandbox?: SandboxProfileLike | null): string {
  const name = sandbox?.name || sandbox?.id || "";
  if (sandbox?.id === "generic-docker" && (name === "Docker 隔离沙箱" || name === "通用后端容器沙箱")) {
    if (isEnglishUI()) return "Docker sandbox";
    const translated = displayCopy("Docker 隔离沙箱");
    return translated !== "Docker 隔离沙箱" ? translated : name;
  }
  return name;
}

export function conversationSandboxOptions(
  sandboxes: ReadonlyArray<SandboxProfileLike> | null | undefined,
  project: SandboxProjectLike | null | undefined,
  selected = "",
): SandboxOption[] {
  const available = (sandboxes || [])
    .filter((s) => s.projectId === project?.id || s.shared)
    .sort((a, b) => SANDBOX_KINDS.indexOf(sandboxKind(a)) - SANDBOX_KINDS.indexOf(sandboxKind(b)));
  const options: SandboxOption[] = [
    { value: "", label: "由 Agent 选择" },
    ...available.map((s) => ({ value: s.id, label: sandboxDisplayName(s), kind: sandboxKind(s) })),
  ];
  if (selected && !available.some((s) => s.id === selected)) {
    options.push({
      value: selected,
      label: uiText(`环境已不可用 · ${selected}`, `Environment unavailable · ${selected}`),
      disabled: true,
    });
  }
  return options;
}

export default function SandboxPicker({ chat, onCreate }: SandboxPickerProps): React.JSX.Element | null {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const disabled = !!(
    chat.busy ||
    chat.sandboxBusy ||
    chat.readOnly
  );
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  if (!chat.projectId) return null;
  if (chat.sandboxLocked) {
    return (
      <span
        className="sandbox-context sandbox-fixed"
        title="任务会话使用任务的运行环境。"
      >
        <HarnessIcon name="lock" size={12} interactive={false} />
        <span data-i18n-skip={chat.workspaceSandbox?.name ? "" : undefined}>
          {sandboxDisplayName(chat.workspaceSandbox) || "任务运行环境"}
        </span>
      </span>
    );
  }
  const project = chat.projects.find((p) => p.id === chat.projectId);
  const options = conversationSandboxOptions(
    chat.sandboxes,
    project,
    chat.sandboxProfileId,
  );
  const selected = options.find((o) => o.value === chat.sandboxProfileId);
  const label = selected?.label || options[0].label;
  const named = !!(selected?.value && !selected.disabled);
  const menuOptions = options
    .filter((o) => !o.disabled)
    .map((o) => ({
      id: o.value,
      label: o.label,
      system: !o.value,
      description: o.value && o.kind ? SANDBOX_KIND_LABELS[o.kind] : "按 AI 助手设置里倾向的沙箱和任务需要自动选择",
      icon: o.value ? "terminal" : "folder",
    }));
  return (
    <span className="menu-anchor sandbox-context" title={label} data-i18n-skip-attrs={named ? "title" : undefined}>
      <button
        ref={trigger}
        type="button"
        className="context-pill sandbox-picker"
        aria-label={`运行环境：${label}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <HarnessIcon name="terminal" size={13} interactive={false} />
        <span data-i18n-skip={named ? "" : undefined}>{label}</span>
        <HarnessIcon name="chevron-down" size={12} interactive={false} />
      </button>
      <SelectMenu
        open={open}
        label="沙箱"
        value={chat.sandboxProfileId || ""}
        options={menuOptions}
        onSelect={(id: string) => void chat.selectSandbox(id)}
        onClose={() => setOpen(false)}
        anchorRef={trigger}
        searchable
        actions={
          onCreate
            ? [
                {
                  id: "new-sandbox",
                  label: "新增沙箱",
                  icon: "plus",
                  onSelect: onCreate,
                },
              ]
            : []
        }
      />
    </span>
  );
}
