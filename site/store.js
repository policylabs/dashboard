// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Reads what the proxy answers for the attestations GitHub stores of a
// digest, and picks the compliance report among them. Nothing here
// touches the DOM or the network, so it runs under node for the tests.

import { PREDICATE_TYPE } from "./report.js";
import { statementOf } from "./signature.js";
import { decompress } from "./snappy.js";

// bundles returns the attestations of a listing, each as the text of its
// sigstore bundle. The store hands a bundle over inline, or compressed
// with snappy, which the proxy passes on in base64.
export function bundles(listing) {
  return (listing?.attestations ?? []).flatMap((entry) => {
    if (entry.bundle) {
      return [JSON.stringify(entry.bundle)];
    }
    if (typeof entry.bundle_snappy === "string") {
      const compressed = Uint8Array.from(atob(entry.bundle_snappy), (c) => c.charCodeAt(0));
      return [new TextDecoder().decode(decompress(compressed))];
    }
    return [];
  });
}

// jsonl returns the attestations of a listing as one file, a bundle a
// line: the form attestation tools read a set of them in.
export function jsonl(listing) {
  return bundles(listing)
    .map((text) => `${JSON.stringify(JSON.parse(text))}\n`)
    .join("");
}

// latestReport returns the compliance report of a listing, as the text of
// its bundle: the one checked last when there are several, as a subject
// is checked again every time it changes. It also tells how many there
// were. It throws when the listing has none.
export function latestReport(listing) {
  const reports = [];
  for (const text of bundles(listing)) {
    let statement;
    try {
      statement = statementOf(JSON.parse(text));
    } catch {
      continue; // not an attestation the page can read
    }
    if (statement?.predicateType === PREDICATE_TYPE) {
      const checked = Date.parse(statement.predicate?.timeChecked ?? "");
      reports.push({ text, checked: Number.isNaN(checked) ? 0 : checked });
    }
  }
  if (reports.length === 0) {
    throw new Error("no compliance report is attested for it");
  }
  reports.sort((a, b) => b.checked - a.checked);
  return { text: reports[0].text, count: reports.length };
}
