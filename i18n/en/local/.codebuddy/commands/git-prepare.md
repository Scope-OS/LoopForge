---
description: "Git prepare: pull the latest code and create a new branch"
argument-hint: [branch name] [base branch (auto-detected by default)]
allowed-tools: ["execute_command", "ask_followup_question"]
---

# /git-prepare

## Usage
```
/git-prepare feat/my-feature
/git-prepare feat/my-feature develop
```

Pulls the latest code and creates a new development branch. Independent of the main devflow workflow; can be used before `/start-devflow`.

## Arguments

| Argument | Required | Default | Description |
|------|------|--------|------|
| Branch name | Yes | — | Name of the new branch (e.g. `feat/xxx`, `fix/xxx`) |
| Base branch | No | Auto-detected | The branch to pull from and branch off (e.g. `develop`, `main`, `master`) |

## Main Agent actions

### Step 1: Parse arguments

1. Extract the branch name (required; if not passed, ask the user for it)
2. Extract the base branch; if not passed, mark it as "to be auto-detected"

### Step 2: Check the working tree state

```bash
git status --porcelain
```

- Uncommitted changes → ask the user to choose: stash / commit / abort
- No changes → continue

### Step 3: Fetch the remote and determine the base branch

```bash
git fetch origin
git symbolic-ref --quiet --short refs/remotes/origin/HEAD
```

- The user passed a base branch → use the user's value
- Otherwise prefer the branch `origin/HEAD` points to, with the `origin/` prefix removed
- If the remote has no HEAD configured → check local `main`, then `master`
- Still undetermined → stop and ask the user; do not guess any other branch

### Step 4: Update the base branch

```bash
git checkout {base branch}
git pull origin {base branch}
```

### Step 5: Create the new branch

```bash
git checkout -b {branch name}
```

### Completion message

Output: Created and switched to the new branch `{branch name}` from `{base branch}`. You can start developing or run `/start-devflow`.

## Notes

- All git commands use `requires_approval: false` (safe operations within the working tree)
- The new branch is not pushed to the remote automatically (it is created locally only)
