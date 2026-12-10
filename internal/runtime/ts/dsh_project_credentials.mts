// The shell executor accepts a trusted, per-command environment after
// Harness filters inherited variables. Only send the current project's bindings.
export const inject = ['shell'];

interface DshShellSpec {
  env?: Record<string, string | undefined>;
}

interface DshShellContext {
  shell: {
    execute(spec: DshShellSpec): unknown;
  };
  on(event: 'dispose', listener: () => void): void;
}

export function apply(ctx: DshShellContext): void {
  const keys = process.env.AGENTFLOW_PROJECT_CREDENTIAL_ENV_KEYS;
  if (!keys) return;

  const env = Object.fromEntries(
    keys.split(',')
      .filter(key => Object.hasOwn(process.env, key))
      .map(key => [key, process.env[key]]),
  );
  const shell = ctx.shell;
  const execute = shell.execute;
  shell.execute = function (this: unknown, spec: DshShellSpec) {
    return execute.call(this, { ...spec, env: { ...env, ...spec.env } });
  };
  ctx.on('dispose', () => { shell.execute = execute; });
}
