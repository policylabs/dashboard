// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";

import { downloadURL, evidenceURL, fetchURL, label, parse, query, repository, resultsURL } from "./source.js";

const PROXY = "https://proxy.example/";

test("no query is the sample", () => {
  const source = parse("");
  assert.deepEqual(source, { kind: "sample" });
  assert.equal(fetchURL(source, ""), "sample/report.intoto.json");
  assert.equal(downloadURL(source), "sample/report.intoto.json");
  assert.equal(query(source), "");
  assert.equal(resultsURL(source, ""), "sample/results.intoto.json");
  assert.equal(repository(source), "");
  assert.equal(evidenceURL(source, PROXY), "");
  assert.deepEqual(parse("?utm_source=x"), { kind: "sample" });
});

test("url: an attestation at an address", () => {
  const address = "https://raw.githubusercontent.com/acme/widget/main/report.intoto.json?x=1&y=2";
  const source = parse(`?url=${encodeURIComponent(address)}`);

  assert.deepEqual(source, { kind: "url", url: address });
  assert.equal(fetchURL(source, ""), address);
  assert.equal(downloadURL(source), address);
  assert.equal(label(source), address);
  // Nothing says where the results of a report at an address are.
  assert.equal(resultsURL(source, PROXY), "");
  assert.deepEqual(parse(query(source)), source);
});

test("url: only https, or this machine", () => {
  assert.equal(parse("?url=http://localhost:8000/r.json").url, "http://localhost:8000/r.json");
  assert.equal(parse("?url=http://127.0.0.1/r.json").url, "http://127.0.0.1/r.json");

  assert.throws(() => parse("?url=http://example.com/r.json"), /https address/);
  assert.throws(() => parse("?url=javascript:alert(1)"), /https address/);
  assert.throws(() => parse("?url=data:application/json,{}"), /https address/);
  assert.throws(() => parse("?url=report.json"), /no valid address/);
  assert.throws(() => parse("?url="), /no valid address/);
});

test("release: a file of a GitHub release, through the proxy", () => {
  const source = parse("?repo=acme/widget&release=release/v1.2.3&asset=report.intoto.json");

  assert.deepEqual(source, { kind: "release", owner: "acme", repo: "widget", tag: "release/v1.2.3", asset: "report.intoto.json" });
  assert.equal(fetchURL(source, PROXY), "https://proxy.example/release/acme/widget/release/v1.2.3/report.intoto.json");
  assert.equal(downloadURL(source), "https://github.com/acme/widget/releases/download/release/v1.2.3/report.intoto.json");
  assert.equal(label(source), "report.intoto.json, in release release/v1.2.3 of acme/widget on GitHub");
  assert.equal(query(source), "?repo=acme%2Fwidget&release=release%2Fv1.2.3&asset=report.intoto.json");
  assert.deepEqual(parse(query(source)), source);
});

test("attestation: the report GitHub stores for a digest, through the proxy", () => {
  const commit = `sha1:${"ab".repeat(20)}`;
  const source = parse(`?repo=acme/widget&digest=${commit.toUpperCase().replace("SHA1", "sha1")}`);

  assert.deepEqual(source, { kind: "attestation", owner: "acme", repo: "widget", digest: commit });
  assert.equal(
    fetchURL(source, PROXY),
    `https://proxy.example/attestations/acme/widget/${commit}?predicate_type=https%3A%2F%2Fpolicylabs.dev%2Fcompliance%2Freport%2Fv0`,
  );
  assert.equal(downloadURL(source), "");
  assert.equal(
    resultsURL(source, PROXY),
    `https://proxy.example/attestations/acme/widget/${commit}?predicate_type=https%3A%2F%2Fcarabiner.dev%2Fampel%2Fresultset%2Fv0`,
  );
  assert.equal(evidenceURL(source, PROXY), `https://proxy.example/attestations/acme/widget/${commit}`);
  assert.equal(repository(source), "acme/widget");
  assert.equal(label(source), `the attestations of ${commit} in acme/widget on GitHub`);
  assert.deepEqual(parse(query(source)), source);
  assert.throws(() => fetchURL(source, ""), /no proxy/);

  assert.equal(parse(`?repo=acme/widget&digest=sha256:${"0".repeat(64)}`).kind, "attestation");
  for (const q of ["?repo=acme/widget&digest=abc", `?repo=acme/widget&digest=sha1:${"0".repeat(64)}`, `?digest=${commit}`]) {
    assert.throws(() => parse(q), /the link names no/, q);
  }
});

test("release: cannot be loaded without a proxy", () => {
  const source = parse("?repo=acme/widget&release=v1&asset=r.json");
  assert.throws(() => fetchURL(source, ""), /no proxy/);
});

test("release: refuses what does not name a file of a release", () => {
  for (const q of [
    "?repo=acme&release=v1&asset=r.json",
    "?repo=acme/widget/extra&release=v1&asset=r.json",
    "?repo=acme/..&release=v1&asset=r.json",
    "?repo=acme/wid%3Fget&release=v1&asset=r.json",
    "?repo=acme/widget&asset=r.json",
    "?repo=acme/widget&release=../v1&asset=r.json",
    "?repo=acme/widget&release=v1",
    "?repo=acme/widget&release=v1&asset=a/b.json",
    "?release=v1&asset=r.json",
  ]) {
    assert.throws(() => parse(q), /the link names no/, q);
  }
});
