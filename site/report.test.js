// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PREDICATE_TYPE, about, groupNote, named, subjectName, summarize, tally, verdict } from "./report.js";

const sample = JSON.parse(readFileSync(new URL("./sample/report.intoto.json", import.meta.url)));

// statement wraps controls in a report, as the predicate has them.
function statement(controls, report = {}) {
  return {
    predicateType: PREDICATE_TYPE,
    subject: [{ digest: { sha1: "abc" } }],
    predicate: { framework: { id: "fw", title: "Framework" }, status: "PASS", controls, ...report },
  };
}

test("sample: reads the report ampel wrote", () => {
  const view = summarize(sample);

  assert.equal(view.framework.title, "Open Source Project Security Baseline");
  assert.equal(view.profile, "maturity-1");
  assert.equal(view.status, "FAIL");
  assert.deepEqual(view.counts, { total: 24, ok: 19, warn: 1, bad: 2, unknown: 2 });
  assert.deepEqual(
    view.groups.map((g) => [g.id, g.requirements.length]),
    [["AC", 4], ["BR", 5], ["DO", 2], ["GV", 2], ["LE", 4], ["QA", 6], ["SA", 0], ["VM", 1]],
  );
  assert.equal(view.subject.digest, "sha1:9f3c2ab41d7e5a60b8c1f2e3d4a5b6c7d8e9f0a1");
  assert.ok(view.timeChecked instanceof Date);

  const failed = view.groups[0].requirements.find((r) => r.id === "OSPS-AC-03.01");
  assert.equal(failed.shortId, "AC-03.01");
  assert.equal(failed.tone, "bad");
  assert.equal(failed.controlTitle, "Protect the Primary Branch from Accidental Modification");
  assert.match(failed.text, /^When a direct commit is attempted .* MUST prevent/);
  assert.deepEqual(failed.assessments[0].messages, ["Direct pushes to the primary branch are not blocked"]);
  assert.equal(failed.assessments[0].evidence[0].name, "branch.bundle.json");
});

test("leaves out what the profile does not ask for and what was excluded", () => {
  const view = summarize(
    statement([
      {
        id: "X-A-01",
        class: "A",
        status: "PASS",
        items: [
          { id: "X-A-01.01", status: "PASS" },
          { id: "X-A-01.02", status: "NOT_APPLICABLE" },
          { id: "X-A-01.03", status: "EXCLUDED" },
        ],
      },
      { id: "X-B-01", class: "B", status: "NOT_APPLICABLE", items: [{ id: "X-B-01.01", status: "NOT_APPLICABLE" }] },
    ]),
  );

  assert.deepEqual(view.counts, { total: 1, ok: 1, warn: 0, bad: 0, unknown: 0 });
  assert.deepEqual(
    view.groups.map((g) => [g.id, g.requirements.map((r) => r.id)]),
    [["A", ["X-A-01.01"]], ["B", []]],
  );
});

test("a control with no items is a requirement itself", () => {
  const view = summarize(
    statement([
      { id: "C-1", title: "One", status: "PARTIAL", assessments: [{ status: "PASS", messages: ["m"] }] },
      { id: "C-2", title: "Two", status: "EXCLUDED" },
    ]),
  );

  const [r] = view.groups[0].requirements;
  assert.equal(view.counts.total, 1);
  assert.equal(r.id, "C-1");
  assert.equal(r.tone, "unknown");
  assert.deepEqual(r.assessments[0].messages, ["m"]);
});

test("an item with an inherited status shows the assessments of its control", () => {
  const view = summarize(
    statement([
      {
        id: "C-1",
        status: "FAIL",
        assessments: [{ status: "FAIL", messages: ["of the control"] }],
        items: [{ id: "C-1.01", status: "FAIL", inherited: true }],
      },
    ]),
  );

  const [r] = view.groups[0].requirements;
  assert.equal(r.inherited, true);
  assert.deepEqual(r.assessments[0].messages, ["of the control"]);
});

test("rejects what is not a compliance report", () => {
  assert.throws(() => summarize({ predicateType: "https://example.com/other", predicate: {} }), /not a compliance report/);
  assert.throws(() => summarize(null), /not a compliance report/);
});

test("verdict names the framework and the profile", () => {
  const view = summarize(sample);
  assert.deepEqual(verdict(view), {
    tone: "bad",
    text: "Does not yet meet the Open Source Project Security Baseline, maturity-1",
  });
  assert.equal(verdict({ ...view, status: "PASS", profile: "" }).text, "Meets the Open Source Project Security Baseline");
  assert.equal(verdict({ ...view, status: "INCOMPLETE" }).tone, "unknown");
});

test("tally says how the requirements ended", () => {
  assert.equal(
    tally({ total: 24, ok: 19, warn: 1, bad: 2, unknown: 2 }),
    "19 of 24 requirements are met. 2 are not met, 1 is met but not enforced, and 2 could not be checked.",
  );
  assert.equal(tally({ total: 3, ok: 2, warn: 0, bad: 1, unknown: 0 }), "2 of 3 requirements are met. 1 is not met.");
  assert.equal(tally({ total: 1, ok: 1, warn: 0, bad: 0, unknown: 0 }), "1 of 1 requirement is met.");
  assert.equal(tally({ total: 0, ok: 0, warn: 0, bad: 0, unknown: 0 }), "No requirements were asked for.");
});

test("groupNote", () => {
  const view = summarize(sample);
  assert.deepEqual(view.groups.map(groupNote), [
    "3 of 4 met",
    "4 of 5 met",
    "All met",
    "All met",
    "All met",
    "4 of 6 met",
    "Nothing asked",
    "0 of 1 met",
  ]);
});

test("subjectName: a commit reads as git names one", () => {
  const sha = "9f3c2ab41d7e5a60b8c1f2e3d4a5b6c7d8e9f0a1";
  const commit = { name: "", digest: `sha1:${sha}` };

  assert.deepEqual(subjectName(commit, "example-org/widget"), { name: "example-org/widget@9f3c2ab", detail: "sha1:9f3c2ab41d7e…" });
  assert.equal(subjectName({ name: "", digest: `gitCommit:${sha}` }, "example-org/widget").name, "example-org/widget@9f3c2ab");
  // The name the report gives, when nothing says where it was found.
  assert.equal(subjectName({ name: "widget", digest: `sha1:${sha}` }).name, "widget@9f3c2ab");
  // Where it was found says more than the name it was given.
  assert.equal(subjectName({ name: "widget", digest: `sha1:${sha}` }, "example-org/widget").name, "example-org/widget@9f3c2ab");
});

test("subjectName: what is not a commit, and what has no name", () => {
  const file = { name: "widget.tar.gz", digest: `sha256:${"ab".repeat(32)}` };

  assert.deepEqual(subjectName(file), { name: "widget.tar.gz", detail: "sha256:abababababab…" });
  assert.equal(subjectName(file, "example-org/widget").name, "example-org/widget");
  assert.deepEqual(subjectName({ name: "", digest: `sha1:${"0".repeat(40)}` }), { name: "sha1:000000000000…", detail: "" });
  assert.deepEqual(subjectName({ name: "", digest: "" }), { name: "Unnamed subject", detail: "" });
});

test("summarize keeps where the definition of the framework is", () => {
  const view = summarize({
    predicateType: PREDICATE_TYPE,
    predicate: {
      framework: {
        id: "fw",
        definition: { uri: "https://example.com/fw/" },
        imports: [{ uri: "https://example.com/fw/a.yaml", digest: { sha256: "ab" } }, { digest: { sha256: "cd" } }],
      },
    },
  });
  assert.deepEqual(view.framework.definition, {
    uri: "https://example.com/fw/",
    digest: {},
    imports: [
      { uri: "https://example.com/fw/a.yaml", digest: { sha256: "ab" } },
      { uri: "", digest: { sha256: "cd" } },
    ],
  });

  // The sample is of a framework split over the files of a directory.
  const { definition } = summarize(sample).framework;
  const dir = "https://raw.githubusercontent.com/ossf/security-baseline/v2026.08.28/baseline/";
  assert.equal(definition.uri, dir);
  assert.deepEqual(definition.digest, {});
  assert.equal(definition.imports.length, 9);
  assert.ok(definition.imports.every((i) => i.uri.startsWith(dir) && /^[a-f0-9]{64}$/.test(i.digest.sha256)));
});

test("named gives the parts of the framework the names of its definition", () => {
  const view = summarize(sample);
  const got = named(view, {
    title: "Open Source Project\nSecurity Baseline",
    description: "A set of security controls\nfor open source projects",
    profiles: [{ id: "maturity-1", title: "Maturity Level 1" }, { id: "maturity-2", title: "Maturity Level 2" }],
    classes: [{ id: "AC", title: "Access Control" }, { id: "BR", title: "Build and Release\n" }],
  });

  assert.equal(got.framework.title, "Open Source Project Security Baseline");
  assert.equal(verdict(got).text, "Does not yet meet the Open Source Project Security Baseline, Maturity Level 1");
  assert.deepEqual(got.groups.slice(0, 3).map((g) => [g.id, g.title]), [["AC", "Access Control"], ["BR", "Build and Release"], ["DO", ""]]);
  assert.match(about(got), /^A set of security controls for open source projects\. Each result below/);
  // The view it was made from is as it was.
  assert.equal(view.groups[0].title, undefined);
  assert.equal(got.groups[0].requirements, view.groups[0].requirements);
});

test("named: a definition that names nothing changes nothing", () => {
  const view = summarize(sample);
  const got = named(view, {});

  assert.equal(got.framework.title, view.framework.title);
  assert.equal(verdict(got).text, verdict(view).text);
  assert.equal(about(got), about(view));
  assert.match(about(view), /^The Open Source Project Security Baseline is a public checklist/);
});

test("an assessment carries the guidance of the report, when it has one", () => {
  const view = summarize(
    statement([
      {
        id: "C-1",
        status: "FAIL",
        assessments: [{ status: "FAIL", guidance: ["publish a scan"] }, { status: "FAIL" }],
      },
    ]),
  );
  const [r] = view.groups.flatMap((g) => g.requirements);
  assert.deepEqual(
    r.assessments.map((a) => a.guidance),
    [["publish a scan"], []],
  );
});
