// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Reads the attestations kept together for a subject, in GitHub's
// attestation store or in the git notes of a commit, and picks the
// compliance report among them. Nothing here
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

// noteBundles returns the attestations of the git note of a commit, each
// as the text of its line: a note keeps one a line, as JSON. Lines that
// are not JSON are left out, as the tools that read notes do.
export function noteBundles(note) {
  return note.split("\n").filter((line) => {
    try {
      return typeof JSON.parse(line) === "object";
    } catch {
      return false;
    }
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
// were. Given a framework, by its id, only its reports are looked at: a
// subject can be checked against several. It throws when the listing has
// none.
export function latestReport(listing, framework = "") {
  return latestAmong(bundles(listing), framework);
}

// latestAmong does as latestReport, of attestations given as the text of
// each.
export function latestAmong(texts, framework = "") {
  const reports = reportsAmong(texts).filter((r) => framework === "" || r.framework === framework);
  if (reports.length === 0) {
    throw new Error(
      framework === "" ? "no compliance report is attested for it" : `no compliance report of the framework ${framework} is attested for it`,
    );
  }
  reports.sort((a, b) => b.checked - a.checked);
  return { text: reports[0].text, count: reports.length };
}

// frameworksAmong returns the ids of the frameworks the attestations
// given have compliance reports of, each once, in the order they come.
export function frameworksAmong(texts) {
  return [...new Set(reportsAmong(texts).map((r) => r.framework))];
}

// reportsAmong returns the compliance reports among attestations given as
// the text of each, with when each was checked and against what.
function reportsAmong(texts) {
  const reports = [];
  for (const text of texts) {
    let statement;
    try {
      statement = statementOf(JSON.parse(text));
    } catch {
      continue; // not an attestation the page can read
    }
    if (statement?.predicateType === PREDICATE_TYPE) {
      const checked = Date.parse(statement.predicate?.timeChecked ?? "");
      reports.push({
        text,
        checked: Number.isNaN(checked) ? 0 : checked,
        framework: String(statement.predicate?.framework?.id ?? ""),
      });
    }
  }
  return reports;
}
