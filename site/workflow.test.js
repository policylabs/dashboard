// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { proposeURL, REUSABLE_REF, WORKFLOW_PATH, workflow } from "./workflow.js";

const repo = { kind: "repo", owner: "example-org", repo: "widget" };

test("workflow: runs at every push to the default branch", () => {
  const text = workflow("trunk");

  assert.match(text, /^---\nname: compliance\n/);
  assert.match(text, /\non:\n  push:\n    branches:\n      - 'trunk'\n/);
  assert.ok(text.endsWith("\n"));
  // It asks for what the reusable workflow needs and for nothing at the top
  assert.match(text, /\npermissions: \{\}\n/);
  for (const permission of ["id-token: write", "attestations: write", "contents: read"]) {
    assert.ok(text.includes(`      ${permission}`), permission);
  }
  assert.ok(
    text.includes(`    uses: policylabs/actions/.github/workflows/osps-baseline.yaml@${REUSABLE_REF} # main\n`),
  );
  // And says nothing of how: the workflow called has its defaults
  assert.doesNotMatch(text, /\n    with:/);
  assert.doesNotMatch(text, /\t| +\n/);
});

test("workflow: a name is written as a pattern that matches it alone", () => {
  assert.ok(workflow("release/1.x").includes("      - 'release/1.x'\n"));
  assert.ok(workflow("c++").includes("      - 'c\\+\\+'\n"));
});

test("workflow: none for a branch that is not known or not one to write", () => {
  for (const branch of [null, undefined, "", "a b", "it's", "feat/*", "!main", "a\nb", "../x", "a//b", 7]) {
    assert.equal(workflow(branch), "", String(branch));
  }
});

test("workflow: calls the commit the dashboard runs on itself", () => {
  const own = readFileSync(new URL("../.github/workflows/compliance.yaml", import.meta.url), "utf8");
  const uses = (text) => text.match(/^\s+uses: (\S+)/m)?.[1];

  assert.match(uses(own) ?? "", /@[a-f0-9]{40}$/);
  assert.equal(uses(workflow("main")), uses(own));
});

test("proposeURL: GitHub's editor on a new file, with the workflow in it", () => {
  const url = new URL(proposeURL(repo, "main"));

  assert.equal(url.origin, "https://github.com");
  assert.equal(url.pathname, "/example-org/widget/new/main");
  assert.deepEqual([...url.searchParams.keys()], ["filename", "value"]);
  assert.equal(url.searchParams.get("filename"), WORKFLOW_PATH);
  assert.equal(url.searchParams.get("value"), workflow("main"));
  // Spaces as %20: a + is not one to every reader of an address
  assert.doesNotMatch(url.search, /\+/);
  // Short enough for an address
  assert.ok(url.href.length < 4000, String(url.href.length));
});

test("proposeURL: the branch is a path, whatever is in its name", () => {
  assert.equal(new URL(proposeURL(repo, "release/1.x")).pathname, "/example-org/widget/new/release/1.x");
  assert.ok(proposeURL(repo, "c++").startsWith("https://github.com/example-org/widget/new/c%2B%2B?"));
  assert.ok(new URL(proposeURL(repo, "c++")).searchParams.get("value").includes("- 'c\\+\\+'\n"));
});

test("proposeURL: none without a branch or a repository to name", () => {
  assert.equal(proposeURL(repo, null), "");
  assert.equal(proposeURL(repo, "a b"), "");
  assert.equal(proposeURL({ owner: "example-org", repo: ".." }, "main"), "");
  assert.equal(proposeURL({ owner: "a/b", repo: "widget" }, "main"), "");
  assert.equal(proposeURL(undefined, "main"), "");
});
