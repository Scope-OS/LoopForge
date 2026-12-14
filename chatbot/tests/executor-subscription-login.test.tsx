import assert from "node:assert/strict";
import { afterEach, test } from "vitest";
import { EXECUTORS, engineMissingKeyMessage, personalEngineConfigured } from "../src/engines.js";
import { credentialFieldConfigured, credentialHint, type CredentialUserLike } from "../src/credentials.js";

const HAN = /[\u3400-\u9fff]/;

afterEach(() => {
  delete document.documentElement.dataset.lang;
});

test("personalEngineConfigured and credentialFieldConfigured recognize connected executor subscriptions", () => {
  for (const [engine, field] of [
    ["codex", "codexApiKey"],
    ["claude-code", "claudeCodeApiKey"],
    ["agy", "agentCli.agy"],
  ] as const) {
    const connectedUser: CredentialUserLike = {
      executorLogins: {
        [engine]: { connected: true, accountLabel: "dev@example.test", authSource: "oauth", activeMode: "subscription" },
      },
    };
    assert.equal(personalEngineConfigured(connectedUser, engine), true, `${engine} should be configured via subscription`);
    assert.equal(credentialFieldConfigured(connectedUser, field), true, `${field} should be configured via subscription`);
    assert.equal(credentialFieldConfigured(connectedUser, "executors"), true, `executors should be configured via ${engine} subscription`);

    const disconnectedUser: CredentialUserLike = {
      executorLogins: { [engine]: { connected: false } },
    };
    assert.equal(personalEngineConfigured(disconnectedUser, engine), false, `${engine} with connected=false should be false`);
    assert.equal(credentialFieldConfigured(disconnectedUser, field), false, `${field} with connected=false should be false`);
  }

  assert.equal(personalEngineConfigured({}, "codex"), false);
  assert.equal(personalEngineConfigured({}, "claude-code"), false);
  assert.equal(personalEngineConfigured({}, "agy"), false);
});

test("engineMissingKeyMessage mentions subscription sign-in for supported executors and still matches credentialHint", () => {
  for (const id of ["codex", "claude-code", "agy"] as const) {
    const executor = EXECUTORS.find((item) => item.id === id)!;
    assert.ok(executor, `executor ${id} should exist`);
    const engine = { id: executor.id, name: executor.label };

    delete document.documentElement.dataset.lang;
    const zh = engineMissingKeyMessage(engine);
    assert.match(zh, /订阅账号|登录/);
    assert.ok(credentialHint(zh), `Chinese missing-key message for ${id} should match credentialHint`);

    document.documentElement.dataset.lang = "en";
    const en = engineMissingKeyMessage(engine);
    assert.doesNotMatch(en, HAN, `English missing-key message for ${id} must contain no CJK`);
    assert.match(en, /Sign in/i);
    assert.ok(credentialHint(en), `English missing-key message for ${id} should match credentialHint`);
  }
});
