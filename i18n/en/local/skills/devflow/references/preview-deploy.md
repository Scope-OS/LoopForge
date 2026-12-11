# Preview and deployment

Do this only when the user explicitly asks for it.

1. Discover the project's existing preflight, build and release scripts and CI configuration; when there is no reliable entry point, stop and state the missing information.
2. Check the current branch, working tree and remote. Do not automatically clean up changes, switch branches or bypass protection rules.
3. Before a commit, push, creating an MR, triggering a pipeline or deploying, show the external write operations that will happen and obtain explicit authorization.
4. Take the environment, pipeline identifier and URL rules from the current project's CI configuration or the user's input; the generic workflow does not store business IDs, internal network addresses or credentials.
5. Return only the real build ID, logs and preview URL from the tools or CI; do not infer success from the branch name.

When a generic Git preflight is needed, run this Skill's bundled [scripts/preflight_preview.sh](../scripts/preflight_preview.sh) with the current directory as the argument; when Bash is unavailable, check manually against the Git checklist in [manual-runtime.md](manual-runtime.md). Do not run it when the project is not a Git repository.
