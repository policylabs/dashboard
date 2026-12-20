// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// What the home page takes: where to look for a report, and what a reader
// typed to say which. Nothing here touches the DOM or the network, so it
// runs under node for the tests.

// The file ampel writes the attestation of a compliance check to, unless
// told otherwise. It is the one looked for in a release that names none.
export const DEFAULT_ASSET = "compliance.intoto.json";

// REPOSITORY is what the page asks for when no place is chosen: a
// repository alone, which is looked up in every place. It has the same
// fields as a place, less the kind.
export const REPOSITORY = {
  placeholder: "https://github.com/owner/repo",
  hint: "Paste a repository to look for its latest report: in its commit notes, in its latest release and in the attestation store.",
};

// PLACES are where a report can be kept, in the order the page offers
// them. The kind is that of the source of a report, see source.js.
export const PLACES = [
  {
    kind: "note",
    label: "Commit notes",
    placeholder: "owner/repo@commit",
    hint: "The report kept in the git notes of a commit of a GitHub repository.",
  },
  {
    kind: "release",
    label: "GitHub release",
    placeholder: "owner/repo@v1.2.3",
    hint: `The report attached to a release as ${DEFAULT_ASSET}, or the address of another file of a release.`,
  },
  {
    kind: "attestation",
    label: "Attestation store",
    placeholder: "owner/repo@commit",
    hint: "The report GitHub's attestation store has for a commit, or for the sha256 of a file.",
  },
];

const NAME = /^[\w.-]+$/;
const REF_SEGMENT = /^[\w.+~@-]+$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FILE_DIGEST = /^(sha256:[a-f0-9]{64}|sha512:[a-f0-9]{128})$/;

// reference reads what a reader typed for a place and returns the source
// of the report it names. It throws, with what to type, when it names
// none.
//
// A repository alone, owner/repo, names every report found for it: see
// discover.js. A repository and what to look at in it are written
// owner/repo@ref. Both with or without github.com before. The address of a page of GitHub about one
// is taken too: of a commit, of a release, of a file of a release.
export function reference(kind, text) {
  const typed = text.trim();
  if (typed === "") {
    throw new Error("Type a repository and what to look at in it.");
  }
  const { owner, repo, ref, asset } = split(typed);

  // A repository and nothing else: the page looks in the three places for
  // what the repository is at now, whichever is chosen.
  if (ref === "" && asset === "") {
    return { kind: "repo", owner, repo };
  }

  switch (kind) {
    case "release":
      if (ref === "" || !ref.split("/").every(isRefSegment)) {
        throw new Error("Name the release after the repository: owner/repo@v1.2.3");
      }
      return { kind, owner, repo, tag: ref, asset: asset || DEFAULT_ASSET };

    case "attestation": {
      const value = ref.toLowerCase();
      if (COMMIT.test(value)) {
        return { kind, owner, repo, digest: `sha1:${value}` };
      }
      if (FILE_DIGEST.test(value)) {
        return { kind, owner, repo, digest: value };
      }
      throw new Error("Name the commit by its full hash, or a file by its digest: owner/repo@sha256:…");
    }

    case "note": {
      const value = ref.toLowerCase();
      if (!COMMIT.test(value)) {
        throw new Error("Name the commit by its full hash, 40 characters: owner/repo@commit");
      }
      return { kind, owner, repo, commit: value };
    }

    default:
      throw new Error("Choose where the report is kept, or type only the repository.");
  }
}

// repositoryTyped reads the repository a reader typed, when a repository
// is all that is asked for: owner/repo, or the address of it or of a page
// of it on GitHub. What else the address names is left aside. It throws,
// with what to type, when it names none.
export function repositoryTyped(text) {
  const typed = text.trim();
  if (typed === "") {
    throw new Error("Type the repository: owner/repo, or its address on GitHub.");
  }
  const { owner, repo } = split(typed);
  return { kind: "repo", owner, repo };
}

// split takes what was typed apart: the repository, what to look at in it
// and, from the address of a file of a release, the name of the file.
function split(typed) {
  const path = typed.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").replace(/[?#].*$/, "");
  const [owner, rest = ""] = cut(path, "/");

  // owner/repo@ref, where the ref may have slashes and at signs of its own
  let [repo, ref] = cut(rest, "@");
  let asset = "";

  // The pages of GitHub: /commit/SHA, /tree/REF, /releases/tag/TAG and
  // /releases/download/TAG/FILE
  const page = /^([^/@]+)\/(commit|tree|releases\/tag|releases\/download)\/(.+)$/.exec(rest);
  if (page) {
    repo = page[1];
    ref = page[3].replace(/\/+$/, "");
    if (page[2] === "releases/download") {
      const at = ref.lastIndexOf("/");
      if (at > 0) {
        asset = ref.slice(at + 1);
        ref = ref.slice(0, at);
      }
    }
  }

  repo = repo.replace(/\.git$/, "").replace(/\/+$/, "");
  if (!isName(owner) || !isName(repo)) {
    throw new Error("Name the repository as it is on GitHub: owner/repo");
  }
  return { owner, repo, ref: decode(ref), asset: decode(asset) };
}

// cut splits a string at the first separator.
function cut(s, sep) {
  const at = s.indexOf(sep);
  return at < 0 ? [s, ""] : [s.slice(0, at), s.slice(at + sep.length)];
}

function decode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function isName(s) {
  return NAME.test(s) && s !== "." && s !== "..";
}

function isRefSegment(s) {
  return REF_SEGMENT.test(s) && s !== "." && s !== "..";
}
