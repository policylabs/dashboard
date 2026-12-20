// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_ASSET, PLACES, REPOSITORY, reference, repositoryTyped } from "./home.js";

const sha = "9f3c2ab41d7e5a60b8c1f2e3d4a5b6c7d8e9f0a1";

test("the places a report is kept, in the order they are offered", () => {
  assert.deepEqual(
    PLACES.map((p) => p.kind),
    ["note", "release", "attestation"],
  );
  assert.ok(PLACES.every((p) => p.label && p.placeholder && p.hint));
});

test("a commit, for its notes and for the attestation store", () => {
  const note = { kind: "note", owner: "acme", repo: "widget", commit: sha };
  const stored = { kind: "attestation", owner: "acme", repo: "widget", digest: `sha1:${sha}` };

  for (const typed of [
    `acme/widget@${sha}`,
    `  acme/widget@${sha.toUpperCase()}  `,
    `github.com/acme/widget@${sha}`,
    `https://github.com/acme/widget/commit/${sha}`,
    `https://www.github.com/acme/widget/commit/${sha}?diff=split#top`,
    `https://github.com/acme/widget/tree/${sha}/`,
    `acme/widget.git@${sha}`,
  ]) {
    assert.deepEqual(reference("note", typed), note, typed);
    assert.deepEqual(reference("attestation", typed), stored, typed);
  }
});

test("the attestation store also takes the digest of a file", () => {
  const digest = `sha256:${"ab".repeat(32)}`;
  assert.deepEqual(reference("attestation", `acme/widget@${digest}`), { kind: "attestation", owner: "acme", repo: "widget", digest });
  assert.throws(() => reference("note", `acme/widget@${digest}`), /full hash/);
});

test("a release, and a file of one", () => {
  const release = { kind: "release", owner: "acme", repo: "widget", tag: "v1.2.3", asset: DEFAULT_ASSET };

  for (const typed of ["acme/widget@v1.2.3", "github.com/acme/widget@v1.2.3", "https://github.com/acme/widget/releases/tag/v1.2.3"]) {
    assert.deepEqual(reference("release", typed), release, typed);
  }
  // A tag with slashes, and one with an at sign
  assert.equal(reference("release", "acme/widget@release/v1.2.3").tag, "release/v1.2.3");
  assert.equal(reference("release", "acme/widget@pkg@1.0.0").tag, "pkg@1.0.0");
  assert.equal(reference("release", "https://github.com/acme/widget/releases/tag/release%2Fv1").tag, "release/v1");

  assert.deepEqual(reference("release", "https://github.com/acme/widget/releases/download/release/v1.2.3/report.intoto.json"), {
    kind: "release",
    owner: "acme",
    repo: "widget",
    tag: "release/v1.2.3",
    asset: "report.intoto.json",
  });
});

test("what names nothing says what to type", () => {
  for (const [kind, typed, message] of [
    ["note", "", /Type a repository/],
    ["note", "   ", /Type a repository/],
    ["note", "widget", /owner\/repo/],
    ["note", "acme/widget@main", /full hash/],
    ["note", `acme/widget@${sha.slice(0, 7)}`, /full hash/],
    ["note", `acme/../widget@${sha}`, /owner\/repo/],
    ["note", `https://gitlab.com/acme/widget@${sha}`, /owner\/repo/],
    ["attestation", "acme/widget@v1.2.3", /full hash, or a file/],
    ["release", "acme/widget@v1 beta", /Name the release/],
    ["release", "acme/widget@../v1", /Name the release/],
    ["elsewhere", `acme/widget@${sha}`, /Choose where/],
    // More than a repository needs a place to look in
    [null, `acme/widget@${sha}`, /Choose where the report is kept, or type only the repository/],
    [null, "acme/widget@v1.2.3", /Choose where/],
    [null, "", /Type a repository/],
  ]) {
    assert.throws(() => reference(kind, typed), message, `${kind}: ${typed}`);
  }
});

test("a repository alone is looked up in every place, whichever is chosen", () => {
  const repo = { kind: "repo", owner: "acme", repo: "widget" };

  for (const typed of [
    "acme/widget",
    "  acme/widget  ",
    "github.com/acme/widget",
    "https://github.com/acme/widget",
    "https://github.com/acme/widget/",
    "https://www.github.com/acme/widget.git",
    "https://github.com/acme/widget?tab=readme#top",
  ]) {
    for (const { kind } of PLACES) {
      assert.deepEqual(reference(kind, typed), repo, `${kind}: ${typed}`);
    }
  }
  // With no place chosen, which is how the page starts
  assert.deepEqual(reference(null, "https://github.com/acme/widget"), repo);
  assert.deepEqual(reference("", "acme/widget"), repo);
  assert.ok(REPOSITORY.placeholder && REPOSITORY.hint);

  assert.throws(() => reference("note", "acme"), /owner\/repo/);
  assert.throws(() => reference("note", "https://gitlab.com/acme/widget"), /owner\/repo/);
});

test("repositoryTyped: a repository, however it is named", () => {
  const repo = { kind: "repo", owner: "acme", repo: "widget" };
  for (const typed of [
    "acme/widget",
    "  acme/widget  ",
    "github.com/acme/widget",
    "https://github.com/acme/widget",
    "https://github.com/acme/widget/",
    "https://github.com/acme/widget.git",
    "https://github.com/acme/widget/tree/main",
    "https://github.com/acme/widget/releases/tag/v1.2.3",
    "acme/widget@v1.2.3",
  ]) {
    assert.deepEqual(repositoryTyped(typed), repo, typed);
  }
});

test("repositoryTyped: says what to type when no repository is named", () => {
  assert.throws(() => repositoryTyped("   "), /Type the repository/);
  for (const typed of ["acme", "acme/", "acme/wid get", "acme/..", "https://example.com/acme/widget"]) {
    assert.throws(() => repositoryTyped(typed), /owner\/repo/, typed);
  }
});
