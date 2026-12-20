// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";

import { downloadURL, evidenceURL, fetchURL, label, lookupURL, noteURLs, parse, query, repository, repositoryURL, resultsURL } from "./source.js";

const PROXY = "https://proxy.example/";

test("no query is the home page, which has no report", () => {
  assert.deepEqual(parse(""), { kind: "home" });
  assert.deepEqual(parse("?utm_source=x"), { kind: "home" });
  assert.equal(query({ kind: "home" }), "");
});

test("the sample that ships with the site", () => {
  const source = parse("?sample");
  assert.deepEqual(source, { kind: "sample" });
  assert.deepEqual(parse("?sample=1&utm_source=x"), source);
  assert.equal(fetchURL(source, ""), "sample/report.intoto.json");
  assert.equal(downloadURL(source), "sample/report.intoto.json");
  assert.equal(query(source), "?sample");
  assert.deepEqual(parse(query(source)), source);
  assert.equal(resultsURL(source, ""), "sample/results.intoto.json");
  assert.equal(repository(source), "");
  assert.equal(evidenceURL(source, PROXY), "");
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

test("note: the report in the git notes of a commit, read from GitHub", () => {
  const commit = "ab".repeat(20);
  const source = parse(`?repo=acme/widget&note=${commit.toUpperCase()}`);

  assert.deepEqual(source, { kind: "note", owner: "acme", repo: "widget", commit });
  assert.deepEqual(noteURLs(source), [
    `https://raw.githubusercontent.com/acme/widget/refs/notes/commits/${commit}`,
    `https://raw.githubusercontent.com/acme/widget/refs/notes/commits/ab/${commit.slice(2)}`,
  ]);
  assert.equal(downloadURL(source), "");
  assert.equal(repository(source), "acme/widget");
  assert.equal(label(source), `the notes of commit ${commit} in acme/widget on GitHub`);
  assert.equal(query(source), `?repo=acme%2Fwidget&note=${commit}`);
  assert.deepEqual(parse(query(source)), source);

  for (const q of ["?repo=acme/widget&note=main", `?repo=acme/widget&note=${commit.slice(0, 7)}`, `?note=${commit}`]) {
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

test("repo: a repository alone, by its address or as owner/name", () => {
  const source = { kind: "repo", owner: "acme", repo: "widget" };

  for (const q of [
    "?repo=https://github.com/acme/widget",
    "?repo=https%3A%2F%2Fgithub.com%2Facme%2Fwidget",
    "?repo=https://github.com/acme/widget/",
    "?repo=https://www.github.com/acme/widget.git",
    "?repo=acme/widget",
  ]) {
    assert.deepEqual(parse(q), source, q);
  }

  // The link is written one way, with the whole address, readable
  assert.equal(query(source), "?repo=https://github.com/acme/widget");
  assert.deepEqual(parse(query(source)), source);
  assert.equal(repositoryURL(source), "https://github.com/acme/widget");
  assert.equal(repository(source), "acme/widget");
  assert.equal(label(source), "acme/widget on GitHub");
  assert.equal(lookupURL(source, "https://proxy.example/"), "https://proxy.example/repo/acme/widget");
  assert.throws(() => lookupURL(source, ""), /no proxy/);
});

test("repo: the address names a report of the repository too", () => {
  assert.deepEqual(parse("?repo=https://github.com/acme/widget&release=v1&asset=r.json"), {
    kind: "release",
    owner: "acme",
    repo: "widget",
    tag: "v1",
    asset: "r.json",
  });
});

test("repo: refuses what is no repository, and those of other hosts", () => {
  for (const [q, message] of [
    ["?repo=", /names no repository/],
    ["?repo=acme", /names no repository/],
    ["?repo=acme/widget/extra", /names no repository/],
    ["?repo=https://github.com/acme", /names no repository/],
    ["?repo=https://github.com/acme/widget/tree/main", /names no repository/],
    ["?repo=https://gitlab.com/acme/widget", /not on GitHub/],
    ["?repo=http://github.com/acme/widget", /not on GitHub/],
    ["?repo=https://github.com.evil.example/acme/widget", /not on GitHub/],
  ]) {
    assert.throws(() => parse(q), message, q);
  }
});

test("framework: the report of one framework, of a digest or a note", () => {
  const sha = "5d0c1f2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d";
  const stored = parse(`?repo=acme/widget&digest=sha1:${sha}&framework=OSPS`);
  assert.equal(stored.framework, "OSPS");
  assert.equal(query(stored), `?repo=acme%2Fwidget&digest=sha1%3A${sha}&framework=OSPS`);

  const note = parse(`?repo=acme/widget&note=${sha}&framework=OSPS`);
  assert.equal(note.framework, "OSPS");
  assert.deepEqual(parse(query(note)), note);

  // A link that names none has none, and is written without
  assert.equal("framework" in parse(`?repo=acme/widget&note=${sha}`), false);
  assert.throws(() => parse(`?repo=acme/widget&note=${sha}&framework=`), /names no framework/);
  assert.throws(() => parse(`?repo=acme/widget&note=${sha}&framework=a b`), /names no framework/);
});
