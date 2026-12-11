# Unified GitHub Sign-In and Repository Authorization

Status: design proposal; the sign-in and account-creation logic has not been changed yet.

## User flow

The sign-in page offers "Continue with GitHub" as the recommended entry, with username/password kept as an alternative sign-in method. On the first GitHub sign-in, a platform account is created automatically, provided the deployment allows registration; users with an existing binding go straight to the workspace. Users do not need to fill in a separate username, password and password confirmation.

Right after signing in, users can immediately try features that do not need a code repository. When a user adds a repository, they connect GitHub repositories on demand and pick one. Do not force users to grant read/write access to private repositories just to enter the platform.

Users with an existing password account first sign in the original way, then explicitly choose "Link GitHub sign-in". After linking, their existing projects, run history, permissions and credentials are all kept.

## Boundary between sign-in and code access

| Purpose | Result | Credential handling |
| --- | --- | --- |
| Sign in to the platform | Resolve the GitHub user identity, create or look up the platform account, issue the platform's own session cookie | Do not write a sign-in-only token into GitToken; do not overwrite existing repository credentials |
| Link a sign-in method | Associate the currently signed-in, re-verified user with a GitHub identity | Requires explicit confirmation; never merge automatically based on the same name or the same email |
| Connect repositories | Obtain code access after the current user explicitly consents, and list accessible repositories | The repository token stays in the user's credential domain; available capabilities are judged by the permissions actually returned |

These two kinds of use can share one GitHub OAuth App and share infrastructure such as the authorization client, device codes and error handling; account association, platform sessions, authorization purpose and token storage must be handled separately. "Revoke repository authorization" must not be interpreted as deleting the platform account, and removing the platform sign-in binding should not implicitly delete repository credentials.

## Choosing between web OAuth redirect and PIN

- Platforms on a fixed domain should prefer web OAuth: click the button, consent on GitHub, return to the platform. Registration needs no extra form. The server configures the Client ID, Client Secret and a trusted callback URL, and validates state, PKCE, the browser-initiated state and the authorization purpose.
- Self-hosted instances can offer PIN sign-in: no web callback has to be configured for arbitrary user domains and no Client Secret has to be distributed; it reuses the current device-code authorization capability.
- PIN requires displaying, copying and entering a device code; it is not the same as one-click web sign-in without a code. The copy should clearly say "Sign in with a device code" to avoid promising something different from what users actually do.
- A single fixed web callback cannot directly cover all self-hosted domains. If a unified sign-in relay service is offered in the future, instance registration, trusted redirects and session delivery must be designed separately; they are not implicitly introduced in the current local authorization approach.
- Repository connection already has the public Client ID of the maintainer-registered LoopForge app built in, so users are not required to create their own app; this does not mean the GitHub registration and sign-in proposed here have been implemented. Never borrow another tool's Client ID or require users to enter a PAT as a prerequisite for sign-in.

## What needs to change in the current code

1. `internal/httpapi/github_auth.go` currently requires the user to be signed in and saves the authorization result directly into that user's GitToken. That flow is repository connection and cannot simply be used as a registration entry.
2. Existing pending-authorization records are keyed by platform user ID. Anonymous sign-in must be bound to an independent, short-lived, unpredictable browser-initiated state; all anonymous users must not share user ID 0, and a platform session must not be established based only on a GitHub username or flow ID submitted by the browser.
3. `internal/httpapi/auth_tokens.go` must explicitly allow the GitHub sign-in capability query, sign-in start, and callback/polling endpoints; these endpoints verify origin, session state and authorization purpose themselves. Repository connection still requires sign-in; authentication-related APIs must not be opened wholesale.
4. Add a persistent external identity mapping in UsersRepo that identifies an identity by provider plus the numeric user ID returned by GitHub, with a unique constraint. The GitHub login, display name and email must never be used as the basis for automatically associating an existing account. A GitHub rename must not produce a duplicate platform account either.
5. `authSetup` and `authRegister` currently only look at `LocalAccountCount()`. Simply adding GitHub registration would mean a deployment that already has GitHub accounts is still judged as a first-time deployment, and a later password registration could wrongly obtain admin. Unify the initialization state and first-admin determination, and guarantee that only one initial admin is produced, across sign-in methods and under concurrency across API instances.
6. Automatic GitHub account creation must obey the existing registration switch. When registration is closed, already-linked accounts can still sign in; unknown identities must not automatically join the instance. Successful GitHub identity verification does not equal access to the deployment.
7. Keep the platform's existing user IDs, project ownership, permissions and signed cookies. Later GitHub sign-ins do not recreate the account, reset roles, or overwrite other executor credentials. Username conflicts must be handled explicitly; a local account with the same name must never be silently taken over.
8. Handle sign-in authorization and repository token refresh separately. When the repository token is revoked or expires, show "Reconnect repository"; the platform account and local password must not be invalidated along with it. Before removing the last available sign-in method, require an alternative sign-in method to be set up.

New models follow UsersRepo domain ownership; use only the existing incremental table-creation mechanism or explicit SQL, and add no startup data migration or seed.

## UI arrangement

- Sign-in page: show the recommended button when a usable GitHub configuration exists; when not configured, keep the password entry and clearly state that the admin has not enabled GitHub sign-in yet. Never show a primary button that only reports 503 after being clicked.
- Use web OAuth when the configuration has a web callback; when only device-code configuration exists, show the device-code flow with clear instructions.
- First sign-in: do not force configuring a model key or repository; first offer a no-key example and optional next steps.
- Personal settings: show "GitHub sign-in linked" and "GitHub repositories connected" separately, explaining the impact of switching/unlinking.
- Repository selection: offer an authorization entry when not connected; when the required repository permissions already exist, go straight to picking a repository, avoiding pointless repeat authorization. GitHub repository selection only decides the project binding; it does not narrow the OAuth repo authorization scope.

## Acceptance focus

- A brand-new GitHub identity completes registration and sign-in; repeated sign-ins with the same identity are still the same user; a GitHub rename does not change the platform user ID.
- A local account with the same name is never merged or taken over; linking a GitHub identity already owned by another user from a local account is explicitly rejected.
- Sign-in authorization never writes a low-privilege token into GitToken or overwrites existing repository authorization.
- Multiple anonymous browsers, multiple tabs, callback replay, user denial, timeouts and service restarts all have deterministic outcomes.
- With registration closed, unknown GitHub identities cannot register automatically; users with existing bindings sign in normally.
- When password registration and GitHub registration happen concurrently, first-admin determination is correct; GitHub-only deployments no longer show the first-time password initialization.
- Web OAuth and device code use the same identity mapping; repository authorization uses a clearly different authorization purpose.
- After a real Client ID is configured, separately verify real web sign-in, real PIN sign-in and real repository selection; when not configured, do not claim real acceptance has been completed.

## Official references

- [GitHub OAuth web and device-code authorization](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
- [One OAuth App can use tokens with different permissions for sign-in and private repository access](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#creating-multiple-tokens-for-oauth-apps)
- [OAuth scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)
