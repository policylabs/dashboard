// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { decompress } from "./snappy.js";

// A bundle as GitHub's attestation store serves it, and what it holds.
const testdata = new URL("../verifier/internal/verify/testdata/", import.meta.url);
const compressed = readFileSync(new URL("workflow.bundle.json.sn", testdata));
const bundle = readFileSync(new URL("workflow.bundle.json", testdata));

test("decompresses a bundle of the attestation store", () => {
  assert.deepEqual(Buffer.from(decompress(compressed)), bundle);
});

test("decompresses literals and every kind of copy", () => {
  const text = (bytes) => Buffer.from(decompress(Uint8Array.from(bytes))).toString();

  assert.equal(text([0]), "");
  // A literal of 3 bytes.
  assert.equal(text([3, 2 << 2, 0x61, 0x62, 0x63]), "abc");
  // "ab", then a copy of 4 bytes from 2 back, which overlaps itself.
  assert.equal(text([6, 1 << 2, 0x61, 0x62, 0b00000001, 2]), "ababab");
  // The same with a two byte offset, and with a four byte one.
  assert.equal(text([6, 1 << 2, 0x61, 0x62, (3 << 2) | 2, 2, 0]), "ababab");
  assert.equal(text([6, 1 << 2, 0x61, 0x62, (3 << 2) | 3, 2, 0, 0, 0]), "ababab");
  // A literal whose length does not fit in the tag: 61 bytes.
  assert.equal(text([61, 60 << 2, 60, ...new Array(61).fill(0x7a)]), "z".repeat(61));
});

test("refuses damaged data", () => {
  for (const bytes of [
    [],
    [3, 2 << 2, 0x61], // a literal cut short
    [3, 2 << 2, 0x61, 0x62, 0x63, 0x64], // more than announced
    [5, 2 << 2, 0x61, 0x62, 0x63], // less than announced
    [6, 1 << 2, 0x61, 0x62, 0b00000001, 9], // a copy from before the start
    [6, 1 << 2, 0x61, 0x62, 0b00000001, 0], // a copy from nowhere
    [0xff, 0xff, 0xff, 0xff, 0x7f], // too large
    compressed.subarray(0, 100),
  ]) {
    assert.throws(() => decompress(Uint8Array.from(bytes)), /snappy/, JSON.stringify([...bytes].slice(0, 8)));
  }
});
