// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";

import { candidates, choices, looked, place } from "./discover.js";
import { DEFAULT_ASSET } from "./home.js";
import { PREDICATE_TYPE } from "./report.js";

const head = "5d0c1f2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d";
const repo = { kind: "repo", owner: "example-org", repo: "widget" };

const stored = { kind: "attestation", owner: "example-org", repo: "widget", digest: `sha1:${head}` };
const note = { kind: "note", owner: "example-org", repo: "widget", commit: head };
const release = { kind: "release", owner: "example-org", repo: "widget", tag: "v1.2.3", asset: DEFAULT_ASSET };

// report returns the text of a compliance report attestation.
function report({ framework = "OSPS", profile = "", checked = "2026-12-01T10:00:00Z", digest = { sha1: head } } = {}) {
  return JSON.stringify({
    _type: "https://in-toto.io/Statement/v1",
    subject: [{ name: "widget", digest }],
    predicateType: PREDICATE_TYPE,
    predicate: { framework: { id: framework }, profile, status: "PASS", timeChecked: checked, controls: [] },
  });
}

test("candidates: the three places, for where the repository is at", () => {
  assert.deepEqual(candidates(repo, { head, release: "v1.2.3" }), [stored, note, release]);
  assert.deepEqual(candidates(repo, { head, release: null }), [stored, note]);
  assert.deepEqual(candidates(repo, { head: null, release: "v1.2.3" }), [release]);
  assert.deepEqual(candidates(repo, { head: null, release: null }), []);
  assert.deepEqual(candidates(repo, undefined), []);
});

test("choices: a report kept in several places is one choice", () => {
  const text = report();
  const found = choices([
    { source: stored, text, kept: null },
    { source: note, text, kept: ["x"] },
    { source: release, text },
  ]);

  assert.equal(found.length, 1);
  // The first place is the one opened, with what was loaded from it
  assert.deepEqual(found[0].source, stored);
  assert.equal(found[0].kept, null);
  assert.deepEqual(found[0].sources, [stored, note, release]);
  assert.equal(found[0].view.framework.id, "OSPS");
});

test("choices: other frameworks, profiles, subjects and checks are other choices", () => {
  const found = choices([
    { source: stored, text: report() },
    { source: stored, text: report({ framework: "SLSA" }) },
    { source: stored, text: report({ profile: "level-2" }) },
    { source: release, text: report({ digest: { sha256: "ab".repeat(32) } }) },
    { source: note, text: report({ checked: "2026-12-05T10:00:00Z" }) },
  ]);

  assert.equal(found.length, 5);
  // The latest check first
  assert.deepEqual(found[0].source, note);
});

test("choices: what is not a report is left out", () => {
  const vsa = JSON.stringify({ _type: "https://in-toto.io/Statement/v1", subject: [], predicateType: "https://slsa.dev/verification_summary/v1", predicate: {} });
  const found = choices([
    { source: release, text: "<html>" },
    { source: release, text: vsa },
    { source: stored, text: report() },
  ]);
  assert.deepEqual(
    found.map((c) => c.source),
    [stored],
  );
  assert.deepEqual(choices([]), []);
});

test("where a report is kept and where it was looked for, in words", () => {
  assert.equal(place(stored), "attestation store");
  assert.equal(place(note), "commit notes");
  assert.equal(place(release), "release v1.2.3");

  assert.deepEqual(looked({ head, release: "v1.2.3" }), [
    "the notes and the stored attestations of commit 5d0c1f2, the head of its default branch",
    "its latest release, v1.2.3",
  ]);
  assert.deepEqual(looked({ head: null, release: null }), ["no commit, as it has none", "no release, as it has none"]);
});
