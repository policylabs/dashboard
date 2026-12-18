// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { summarize } from "./report.js";
import { RESULT_SET_TYPE, RESULT_TYPE, adviceFor, guidance, todo } from "./results.js";

const read = (name) => JSON.parse(readFileSync(new URL(`./sample/${name}`, import.meta.url)));
const view = summarize(read("report.intoto.json"));
const index = guidance([read("results.intoto.json")]);

const requirement = (id) => view.groups.flatMap((g) => g.requirements).find((r) => r.id === id);

test("sample: the guidance of the policies that failed", () => {
  assert.deepEqual([...index.keys()], ["OSPS-AC-03.01", "OSPS-BR-01.01", "OSPS-VM-02.01"]);
  assert.deepEqual(adviceFor(requirement("OSPS-VM-02.01"), index), [
    {
      problem: "No security contacts found",
      fix: "Add a SECURITY.md file, or list the security contacts in SECURITY-INSIGHTS.yml.",
    },
  ]);
  // Not enforced: there is still something to do.
  assert.match(adviceFor(requirement("OSPS-BR-01.01"), index)[0].fix, /environment variable/);
  // Met, and not checked: the policies have nothing to say.
  assert.deepEqual(adviceFor(requirement("OSPS-AC-01.01"), index), []);
  assert.deepEqual(adviceFor(requirement("OSPS-QA-02.01"), index), []);
});

test("sample: what there is to do, the worst first", () => {
  assert.deepEqual(
    todo(view, index).map((t) => [t.requirement.id, t.requirement.tone, t.advice.length]),
    [
      ["OSPS-AC-03.01", "bad", 1],
      ["OSPS-VM-02.01", "bad", 1],
      ["OSPS-BR-01.01", "warn", 1],
      ["OSPS-QA-02.01", "unknown", 0],
      ["OSPS-QA-05.01", "unknown", 0],
    ],
  );
  assert.equal(todo(view, new Map()).length, 5);
});

test("guidance reads result sets and single results, and nothing else", () => {
  const failed = (message, fix) => ({ status: "FAIL", error: { message, guidance: fix } });
  const got = guidance([
    { predicateType: RESULT_SET_TYPE, predicate: { results: [{ policy: { id: "P1" }, evalResults: [failed("a", "do a"), { status: "PASS" }] }] } },
    { predicateType: RESULT_TYPE, predicate: { policy: { id: "P1" }, evalResults: [failed("b", "do b")] } },
    { predicateType: RESULT_TYPE, predicate: { policy: { id: "P2" }, evalResults: [{ status: "PASS", assessment: { message: "fine" } }] } },
    { predicateType: "https://example.com/other", predicate: { results: [{ policy: { id: "P3" }, evalResults: [failed("c", "do c")] }] } },
    { predicateType: RESULT_SET_TYPE },
    null,
  ]);

  assert.deepEqual([...got], [["P1", [{ problem: "a", fix: "do a" }, { problem: "b", fix: "do b" }]]]);
});

test("adviceFor leaves out duplicates and what has no fix", () => {
  const got = adviceFor(
    { tone: "bad", assessments: [{ policy: "P1" }, { policy: "P1" }, { policy: "P2" }] },
    new Map([
      ["P1", [{ problem: "a", fix: "do a" }, { problem: "only a problem", fix: "" }]],
      ["P2", [{ problem: "a", fix: "do a" }, { problem: "b", fix: "do b" }]],
    ]),
  );
  assert.deepEqual(got, [{ problem: "a", fix: "do a" }, { problem: "b", fix: "do b" }]);
});
