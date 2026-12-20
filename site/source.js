// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Where the page loads its report from. The address of the page says it,
// so a link to the page is a link to a report:
//
//   (nothing)                              no report: the home page, which
//                                          asks for one
//   ?sample                                the sample that ships with the site
//   ?url=URL                               an attestation at an https URL that
//                                          lets other sites read it
//   ?repo=https://github.com/OWNER/REPO    the reports found for a repository
//                                          where it is at now: see discover.js.
//                                          ?repo=OWNER/REPO is taken for the
//                                          same, on GitHub, and the page moves
//                                          to the address with the whole URL
//   ?repo=OWNER/REPO&release=TAG&asset=FILE
//                                          a file attached to a GitHub release,
//                                          fetched through the proxy
//   ?repo=OWNER/REPO&digest=ALGO:HEX       the compliance report GitHub's
//                                          attestation store has for a digest:
//                                          the sha1 of a commit, the sha256 of
//                                          a file. Also through the proxy
//   ?repo=OWNER/REPO&note=COMMIT           the compliance report in the git
//                                          notes of a commit of a GitHub
//                                          repository, read from GitHub
//   ...&framework=ID                       with a digest or a note: the report
//                                          of that framework, when the subject
//                                          was checked against several
//
// Nothing here touches the DOM or the network, so it runs under node for
// the tests.

import { PREDICATE_TYPE } from "./report.js";
import { RESULT_SET_TYPE } from "./results.js";

const SAMPLE_URL = "sample/report.intoto.json";
const SAMPLE_RESULTS_URL = "sample/results.intoto.json";

const NAME = /^[\w.-]+$/;
const REF_SEGMENT = /^[\w.+~@-]+$/;
const DIGEST = /^(sha1:[a-f0-9]{40}|sha256:[a-f0-9]{64}|sha512:[a-f0-9]{128})$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FRAMEWORK = /^[\w.:-]{1,128}$/;

// Where the tools that attest keep the notes of commits.
const NOTES_REF = "refs/notes/commits";

// parse reads the source of the report from the query of the page's
// address. It throws when the query names a source it cannot be.
export function parse(search) {
  const params = new URLSearchParams(search);

  if (params.has("url")) {
    return { kind: "url", url: checkedURL(params.get("url")) };
  }

  if (["repo", "digest", "note", "release", "asset"].some((name) => params.has(name))) {
    const { owner, repo } = repositoryOf(params.get("repo") ?? "");
    if (!["digest", "note", "release", "asset"].some((name) => params.has(name))) {
      return { kind: "repo", owner, repo };
    }

    if (params.has("digest")) {
      const digest = params.get("digest").toLowerCase();
      if (!DIGEST.test(digest)) {
        throw new Error("the link names no digest, as sha1, sha256 or sha512 and its value");
      }
      return { kind: "attestation", owner, repo, digest, ...frameworkOf(params) };
    }

    if (params.has("note")) {
      const commit = params.get("note").toLowerCase();
      if (!COMMIT.test(commit)) {
        throw new Error("the link names no commit, by its full hash");
      }
      return { kind: "note", owner, repo, commit, ...frameworkOf(params) };
    }

    const tag = params.get("release") ?? "";
    const asset = params.get("asset") ?? "";
    if (tag === "" || !tag.split("/").every(isRefSegment)) {
      throw new Error("the link names no release");
    }
    if (!isRefSegment(asset)) {
      throw new Error("the link names no file of the release");
    }
    return { kind: "release", owner, repo, tag, asset };
  }

  return params.has("sample") ? { kind: "sample" } : { kind: "home" };
}

// frameworkOf reads the framework a link asks the report of, by its id.
// A link that names none asks for the report checked last.
function frameworkOf(params) {
  if (!params.has("framework")) {
    return {};
  }
  const framework = params.get("framework");
  if (!FRAMEWORK.test(framework)) {
    throw new Error("the link names no framework, by its id");
  }
  return { framework };
}

// repositoryOf reads the repository a link names: as its address, or as
// owner/name, which is taken to be on GitHub. Only GitHub's are read for
// now. The address is how a link is to name one, so that those of other
// hosts can be told apart when they are read too.
function repositoryOf(value) {
  let path = value;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new Error("the link names no repository, by its address or as owner/name");
    }
    if (url.protocol !== "https:" || !/^(www\.)?github\.com$/i.test(url.hostname)) {
      throw new Error("the link names a repository that is not on GitHub, the only host read for now");
    }
    path = url.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  }
  const [owner, repo, ...rest] = path.split("/");
  if (rest.length > 0 || !isName(owner) || !isName(repo)) {
    throw new Error("the link names no repository, by its address or as owner/name");
  }
  return { owner, repo };
}

// repositoryURL returns the address of the repository of a source.
export function repositoryURL(source) {
  return `https://github.com/${source.owner}/${source.repo}`;
}

// lookupURL returns the address that tells where a repository is at: the
// head of its default branch and its latest release. It is the proxy's.
export function lookupURL(source, proxy) {
  return `${proxyBase(proxy)}/repo/${source.owner}/${source.repo}`;
}

// checkedURL returns the URL when the page may fetch a report from it:
// over https, or from this machine when developing.
function checkedURL(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("the link has no valid address for the report");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("the report has to be at an https address");
  }
  return url.href;
}

function isName(s) {
  return typeof s === "string" && NAME.test(s) && s !== "." && s !== "..";
}

function isRefSegment(s) {
  return REF_SEGMENT.test(s) && s !== "." && s !== "..";
}

// fetchURL returns the address to fetch the report of a source from.
// proxy is the address of the CORS proxy, empty when the site has none:
// a source that needs it then cannot be loaded, and this throws.
export function fetchURL(source, proxy) {
  switch (source.kind) {
    case "url":
      return source.url;
    case "release":
      return `${proxyBase(proxy)}/release/${releasePath(source)}`;
    case "attestation": {
      // Only the reports: a digest can have many attestations.
      const filter = new URLSearchParams({ predicate_type: PREDICATE_TYPE });
      return `${proxyBase(proxy)}/attestations/${source.owner}/${source.repo}/${source.digest}?${filter}`;
    }
    default:
      return SAMPLE_URL;
  }
}

// noteURLs returns the addresses the note of the commit of a source can
// be at, in GitHub's copy of the repository, which other sites may read.
// Git keeps the notes of a repository in a tree: each in a file named
// after its commit, or, once there are many, under a directory named
// after the first two characters of it.
export function noteURLs(source) {
  const base = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${NOTES_REF}`;
  return [`${base}/${source.commit}`, `${base}/${source.commit.slice(0, 2)}/${source.commit.slice(2)}`];
}

// resultsURL returns the address of the results of the policy evaluations
// the report of a source was drawn from, where the guidance of the
// policies is. It is empty for a source that does not say where they are:
// only the attestation store does, which keeps them by the same digest.
export function resultsURL(source, proxy) {
  switch (source.kind) {
    case "sample":
      return SAMPLE_RESULTS_URL;
    case "attestation": {
      const filter = new URLSearchParams({ predicate_type: RESULT_SET_TYPE });
      return `${proxyBase(proxy)}/attestations/${source.owner}/${source.repo}/${source.digest}?${filter}`;
    }
    default:
      return "";
  }
}

// evidenceURL returns the address of every attestation the source has for
// the subject of the report: the evidence the policies looked at, their
// results and the report. It is empty for a source that only has the
// report: only the attestation store keeps them together, by the digest.
export function evidenceURL(source, proxy) {
  if (source.kind !== "attestation") {
    return "";
  }
  return `${proxyBase(proxy)}/attestations/${source.owner}/${source.repo}/${source.digest}`;
}

function proxyBase(proxy) {
  if (!proxy) {
    throw new Error("this copy of the dashboard has no proxy to read GitHub through");
  }
  return proxy.replace(/\/+$/, "");
}

// downloadURL returns the address a reader gets the attestation from: the
// original, not the proxy's copy. It is empty for an attestation of the
// store, which has no address of its own.
export function downloadURL(source) {
  switch (source.kind) {
    case "url":
      return source.url;
    case "attestation":
    case "note":
      return "";
    case "release":
      return `https://github.com/${source.owner}/${source.repo}/releases/download/${[...source.tag.split("/"), source.asset].map(encodeURIComponent).join("/")}`;
    default:
      return SAMPLE_URL;
  }
}

function releasePath(source) {
  return [source.owner, source.repo, ...source.tag.split("/"), source.asset].map(encodeURIComponent).join("/");
}

// query returns the query that makes the page load the source, in one
// spelling whatever the link it was read from looked like. It is empty
// for the sample.
export function query(source) {
  switch (source.kind) {
    case "url":
      return `?${new URLSearchParams({ url: source.url })}`;
    case "release":
      return `?${new URLSearchParams({ repo: `${source.owner}/${source.repo}`, release: source.tag, asset: source.asset })}`;
    case "attestation":
      return `?${new URLSearchParams({ repo: `${source.owner}/${source.repo}`, digest: source.digest, ...ofFramework(source) })}`;
    case "note":
      return `?${new URLSearchParams({ repo: `${source.owner}/${source.repo}`, note: source.commit, ...ofFramework(source) })}`;
    case "repo":
      // Written out, not encoded: the address is made of what a query
      // takes as it is, and a link a person can read is one they can edit.
      return `?repo=${repositoryURL(source)}`;
    case "sample":
      return "?sample";
    default:
      return "";
  }
}

function ofFramework(source) {
  return source.framework ? { framework: source.framework } : {};
}

// repository returns the repository a source finds the report in, as
// owner/name. It is empty for a source that names none.
export function repository(source) {
  return source.owner && source.repo ? `${source.owner}/${source.repo}` : "";
}

// label says where the report comes from, for a reader.
export function label(source) {
  switch (source.kind) {
    case "url":
      return source.url;
    case "release":
      return `${source.asset}, in release ${source.tag} of ${source.owner}/${source.repo} on GitHub`;
    case "attestation":
      return `the attestations of ${source.digest} in ${source.owner}/${source.repo} on GitHub`;
    case "note":
      return `the notes of commit ${source.commit} in ${source.owner}/${source.repo} on GitHub`;
    case "repo":
      return `${source.owner}/${source.repo} on GitHub`;
    default:
      return "the sample that ships with the dashboard";
  }
}
