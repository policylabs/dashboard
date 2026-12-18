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

// A set made of groups of policies, as the OSPS Baseline set is: a group
// checks a control with one or more policies, in blocks. The report names
// the group, and what to do is said by the policies inside it.
test("guidance reads the groups of a set, under the id of the group", () => {
  const failed = (message, fix) => ({ status: "FAIL", error: { message, guidance: fix } });
  const policy = (id, ...evalResults) => ({ policy: { id }, evalResults });
  const got = guidance([
    {
      predicateType: RESULT_SET_TYPE,
      predicate: {
        groups: [
          {
            status: "FAIL",
            group: { id: "G1" },
            // The error of a block repeats that of its policies: it is not read.
            evalResults: [
              { status: "FAIL", results: [policy("P1", failed("a", "do a")), policy("P2", { status: "PASS" })], error: { message: "a" } },
              { status: "FAIL", results: [policy("P3", failed("b", "do b"))] },
            ],
            Error: "Evaluation failed by blocks [#0, #1]",
          },
          // Failed before any of its policies ran: all there is is its error.
          { status: "FAIL", group: { id: "G2" }, Error: "no matching attestations to read the chained subject #0" },
          { status: "PASS", group: { id: "G3" }, evalResults: [{ status: "PASS", results: [policy("P4", { status: "PASS" })] }] },
          { status: "FAIL", evalResults: [{ results: [policy("P5", failed("c", "do c"))] }] },
          null,
        ],
      },
    },
  ]);

  assert.deepEqual(
    [...got],
    [
      ["P1", [{ problem: "a", fix: "do a" }]],
      ["P3", [{ problem: "b", fix: "do b" }]],
      [
        "G1",
        [
          { problem: "a", fix: "do a" },
          { problem: "b", fix: "do b" },
        ],
      ],
      ["G2", [{ problem: "no matching attestations to read the chained subject #0", fix: "" }]],
      ["P5", [{ problem: "c", fix: "do c" }]],
    ],
  );

  // The report names the group
  assert.deepEqual(adviceFor({ tone: "bad", assessments: [{ policy: "G1" }] }, got), [
    { problem: "a", fix: "do a" },
    { problem: "b", fix: "do b" },
  ]);
});

test("adviceFor leaves out duplicates and what says nothing", () => {
  const got = adviceFor(
    { tone: "bad", assessments: [{ policy: "P1" }, { policy: "P1" }, { policy: "P2" }] },
    new Map([
      ["P1", [{ problem: "a", fix: "do a" }, { problem: "only a problem", fix: "" }, { problem: "", fix: "" }]],
      ["P2", [{ problem: "a", fix: "do a" }, { problem: "b", fix: "do b" }]],
    ]),
  );
  assert.deepEqual(got, [{ problem: "a", fix: "do a" }, { problem: "only a problem", fix: "" }, { problem: "b", fix: "do b" }]);
});
