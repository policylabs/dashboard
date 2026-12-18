// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";

import { describe, statementOf } from "./signature.js";

const statement = { _type: "https://in-toto.io/Statement/v1", predicateType: "https://example.com/p", predicate: { name: "café" } };
const payload = Buffer.from(JSON.stringify(statement)).toString("base64");

test("statementOf reads the statement out of every form of attestation", () => {
  assert.deepEqual(statementOf({ mediaType: "bundle", dsseEnvelope: { payload, payloadType: "x" } }), statement);
  assert.deepEqual(statementOf({ payload, payloadType: "x", signatures: [] }), statement);
  assert.deepEqual(statementOf(statement), statement);
});

test("describe: while the verifier works, and when it concludes nothing", () => {
  assert.equal(describe(null).title, "Checking the signature…");

  const failed = describe(new Error("the verifier could not be loaded: no WebAssembly"));
  assert.equal(failed.tone, "warn");
  assert.equal(failed.title, "The signature was not checked");
  assert.deepEqual(failed.notes, ["The verifier could not be loaded: no WebAssembly."]);
});

test("describe: a verified signature names its signers without judging them", () => {
  const got = describe({
    status: "VERIFIED",
    signers: [
      {
        kind: "sigstore",
        identity: "https://github.com/acme/widget/.github/workflows/release.yml@refs/heads/main",
        issuer: "https://token.actions.githubusercontent.com",
        repository: "https://github.com/acme/widget",
      },
      { kind: "key", identity: "abc123" },
    ],
  });

  assert.equal(got.tone, "ok");
  assert.equal(got.title, "Signature verified in your browser");
  assert.deepEqual(got.signers, [
    {
      identity: "https://github.com/acme/widget/.github/workflows/release.yml@refs/heads/main",
      details: ["Identity confirmed by token.actions.githubusercontent.com", "Source repository https://github.com/acme/widget"],
    },
    { identity: "abc123", details: ["Identified by a key"] },
  ]);
  assert.match(got.notes[0], /does not judge/);
});

test("describe: what did not verify names no signer", () => {
  const unsigned = describe({ status: "UNSIGNED", signers: [] });
  assert.equal(unsigned.tone, "warn");
  assert.equal(unsigned.title, "This report is not signed");

  const failed = describe({ status: "FAILED", signers: [], reason: "digest mismatch" });
  assert.equal(failed.tone, "bad");
  assert.deepEqual(failed.notes, ["The report may not be what was signed.", "digest mismatch"]);
  assert.deepEqual(failed.signers, []);

  const unverifiable = describe({ status: "UNVERIFIABLE", signers: [], reason: "no key" });
  assert.equal(unverifiable.tone, "warn");
  assert.equal(unverifiable.title, "Signed, but the signature could not be checked");
  assert.deepEqual(unverifiable.notes, ["no key"]);
});
