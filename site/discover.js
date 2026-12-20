// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Finds the reports of a repository when the page is told nothing more
// than which: it looks where a project keeps them for what the repository
// is at now. Nothing here touches the DOM or the network, so it runs
// under node for the tests.

import { DEFAULT_ASSET } from "./home.js";
import { summarize } from "./report.js";
import { statementOf } from "./signature.js";

// candidates returns the sources a report of a repository is looked for
// in, given where the repository is at: the commit at the head of its
// default branch and the tag of its latest release, either null when it
// has none.
//
// The attestation store comes first and the notes after it: when the same
// report is in several places the first is the one opened, and those two
// keep the results and the evidence with the report.
export function candidates({ owner, repo }, at) {
  const sources = [];
  if (at?.head) {
    sources.push({ kind: "attestation", owner, repo, digest: `sha1:${at.head}` });
    sources.push({ kind: "note", owner, repo, commit: at.head });
  }
  if (at?.release) {
    sources.push({ kind: "release", owner, repo, tag: at.release, asset: DEFAULT_ASSET });
  }
  return sources;
}

// choices returns the reports to choose from among those found, each
// given as the source it was loaded from with what was loaded. A report
// kept in several places is one choice, which lists them all in sources
// and opens the first. What was found that is not a report is left out.
//
// Two are the same report when they are of the same check: the same
// framework and profile, of the same subject, at the same time. The
// choices are in the order of the check, the latest first.
export function choices(found) {
  const byCheck = new Map();
  for (const loaded of found) {
    let view;
    try {
      view = summarize(statementOf(JSON.parse(loaded.text)));
    } catch {
      continue;
    }
    const key = JSON.stringify([
      view.framework.id,
      view.framework.version,
      view.profile,
      view.subject.digest,
      view.timeChecked?.getTime() ?? null,
    ]);
    const same = byCheck.get(key);
    if (same) {
      same.sources.push(loaded.source);
    } else {
      byCheck.set(key, { ...loaded, view, sources: [loaded.source] });
    }
  }
  return [...byCheck.values()].sort((a, b) => (b.view.timeChecked?.getTime() ?? 0) - (a.view.timeChecked?.getTime() ?? 0));
}

// PLACE says where a source keeps a report, in a few words.
export function place(source) {
  switch (source.kind) {
    case "attestation":
      return "attestation store";
    case "note":
      return "commit notes";
    case "release":
      return `release ${source.tag}`;
    default:
      return "";
  }
}

// looked says where the reports of a repository were looked for, for a
// reader who is shown none or several.
export function looked(at) {
  const places = [];
  if (at?.head) {
    places.push(`the notes and the stored attestations of commit ${at.head.slice(0, 7)}, the head of its default branch`);
  } else {
    places.push("no commit, as it has none");
  }
  places.push(at?.release ? `its latest release, ${at.release}` : "no release, as it has none");
  return places;
}
