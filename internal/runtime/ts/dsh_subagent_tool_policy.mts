export const inject = ["tools"];

interface DshToolGuardInput {
  name: string;
  agent?: {
    session?: {
      header?: {
        origin?: string;
        delegationDepth?: number;
      };
    };
  };
}

interface DshToolPolicyContext {
  tools: {
    guard(handler: (input: DshToolGuardInput) => string | undefined): void;
  };
}

interface DshToolPolicyConfig {
  subagentBlockedTools: Iterable<string>;
}

export function apply(ctx: DshToolPolicyContext, config: DshToolPolicyConfig): void {
  const mainBotOnly = new Set(config.subagentBlockedTools);
  ctx.tools.guard(({ name, agent }) => {
    if (!mainBotOnly.has(name)) return;
    // The Harness supplies the executing agent to the tool pipeline. The
    // session header preserves child identity across presets and resumes.
    const session = agent?.session?.header;
    if (!session || session.origin === "subagent" || (session.delegationDepth ?? 0) > 0) {
      return "Only Main Bot can use this tool. Report the requested action to Main Bot.";
    }
  });
}
