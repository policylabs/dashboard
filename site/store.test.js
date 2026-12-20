// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PREDICATE_TYPE } from "./report.js";
import { statementOf } from "./signature.js";
import { bundles, frameworksAmong, jsonl, latestAmong, latestReport, noteBundles } from "./store.js";

const compressed = readFileSync(
  new URL("../verifier/internal/verify/testdata/workflow.bundle.json.sn", import.meta.url),
).toString("base64");

// bundle wraps a statement as the store has it: in a DSSE envelope.
function bundle(predicateType, predicate = {}) {
  const statement = { _type: "https://in-toto.io/Statement/v1", predicateType, predicate };
  return {
    mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
    dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement)).toString("base64"), payloadType: "application/vnd.in-toto+json" },
  };
}

test("bundles reads inline and compressed bundles", () => {
  const got = bundles({
    attestations: [{ bundle: bundle("https://example.com/a"), bundle_snappy: undefined }, { bundle: null, bundle_snappy: compressed }, { bundle: null }],
  });

  assert.equal(got.length, 2);
  assert.equal(statementOf(JSON.parse(got[0])).predicateType, "https://example.com/a");
  assert.equal(statementOf(JSON.parse(got[1])).predicateType, "https://slsa.dev/provenance/v1");
  assert.deepEqual(bundles({}), []);
  assert.deepEqual(bundles(null), []);
});

test("jsonl writes a bundle a line", () => {
  const got = jsonl({
    attestations: [{ bundle: bundle("https://example.com/a") }, { bundle: null, bundle_snappy: compressed }],
  });

  const lines = got.split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "");
  assert.equal(statementOf(JSON.parse(lines[0])).predicateType, "https://example.com/a");
  assert.equal(statementOf(JSON.parse(lines[1])).predicateType, "https://slsa.dev/provenance/v1");
  assert.equal(jsonl({ attestations: [] }), "");
});

test("latestReport picks the compliance report checked last", () => {
  const got = latestReport({
    attestations: [
      { bundle: bundle(PREDICATE_TYPE, { timeChecked: "2026-12-01T10:00:00Z", status: "FAIL" }) },
      { bundle: null, bundle_snappy: compressed },
      { bundle: bundle(PREDICATE_TYPE, { timeChecked: "2026-12-14T10:00:00Z", status: "PASS" }) },
      { bundle: bundle(PREDICATE_TYPE, { status: "INCOMPLETE" }) },
      { bundle: { not: "a bundle", dsseEnvelope: { payload: "!!!" } } },
    ],
  });

  assert.equal(got.count, 3);
  assert.equal(statementOf(JSON.parse(got.text)).predicate.status, "PASS");
});

test("latestReport: no report among the attestations", () => {
  assert.throws(() => latestReport({ attestations: [{ bundle: null, bundle_snappy: compressed }] }), /no compliance report/);
  assert.throws(() => latestReport({ attestations: [] }), /no compliance report/);
});

test("noteBundles reads a note a line at a time", () => {
  const first = JSON.stringify(bundle("https://example.com/a"));
  const report = JSON.stringify(bundle(PREDICATE_TYPE, { timeChecked: "2026-12-14T10:00:00Z", status: "PASS" }));
  const got = noteBundles(`${first}\nnot json\n\n  \n"a string"\n${report}`);

  assert.deepEqual(got, [first, report]);
  assert.deepEqual(noteBundles(""), []);
  assert.equal(latestAmong(got).text, report);
  assert.throws(() => latestAmong([first]), /no compliance report/);
});

test("a subject checked against several frameworks has a latest report of each", () => {
  const of = (framework, timeChecked) =>
    JSON.stringify({ predicateType: "https://policylabs.dev/compliance/report/v0", predicate: { framework: { id: framework }, timeChecked } });
  const texts = [
    of("OSPS", "2026-12-01T10:00:00Z"),
    of("SLSA", "2026-12-03T10:00:00Z"),
    "not json",
    of("OSPS", "2026-12-02T10:00:00Z"),
  ];

  assert.deepEqual(frameworksAmong(texts), ["OSPS", "SLSA"]);
  assert.deepEqual(frameworksAmong(["not json"]), []);

  // With no framework named, the one checked last of them all
  assert.deepEqual(latestAmong(texts), { text: texts[1], count: 3 });
  assert.deepEqual(latestAmong(texts, "OSPS"), { text: texts[3], count: 2 });
  assert.deepEqual(latestAmong(texts, "SLSA"), { text: texts[1], count: 1 });
  assert.throws(() => latestAmong(texts, "NIST"), /no compliance report of the framework NIST/);
});
