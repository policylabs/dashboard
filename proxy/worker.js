// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// CORS proxy for the PolicyLabs dashboard. It runs as a Cloudflare Worker
// and gives the browser the two things GitHub serves without CORS headers:
// attestation bundles from the attestation store, and release assets. It
// also tells where a repository is at, which GitHub's API does let a page
// read, but only a few times an hour without a token.
//
// This file is deployed as is: one ES module, no dependencies, no build.
//
// Routes:
//
//   GET /attestations/{owner}/{repo}/{digest}[?predicate_type=...]
//   GET /release/{owner}/{repo}/{tag}/{asset}
//   GET /repo/{owner}/{repo}
//
// Environment (all optional):
//
//   GITHUB_TOKEN     sent to api.github.com only, for the higher rate limit
//   ALLOWED_ORIGINS  comma-separated origins that may read; unset means any
//   ALLOWED_REPOS    comma-separated "owner/repo" or "owner/*"; unset means any

const GITHUB_API = "https://api.github.com";
const GITHUB = "https://github.com";
const USER_AGENT = "policylabs-dashboard-proxy";

// One listing page. Each attestation costs a subrequest for its bundle and
// the Workers free plan allows 50 per invocation.
const MAX_ATTESTATIONS = 30;

// Attestations and checksums are small; this keeps the proxy from being
// used to mirror release binaries.
const MAX_ASSET_BYTES = 5 * 1024 * 1024;

const MAX_PREDICATE_TYPE_LENGTH = 512;

const NAME = /^[\w.-]+$/;
const REF_SEGMENT = /^[\w.+~@-]+$/;
// The digests GitHub stores attestations by: those of files, and the sha1
// of a commit or a tag for what is attested of the source.
const COMMIT = /^[a-f0-9]{40}$/;
const DIGEST = /^(sha1:[a-f0-9]{40}|sha256:[a-f0-9]{64}|sha512:[a-f0-9]{128})$/;

class HTTPError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export default {
  async fetch(request, env = {}) {
    let response;
    try {
      response = await route(request, env);
    } catch (err) {
      response =
        err instanceof HTTPError
          ? json({ error: err.message }, err.status)
          : json({ error: "upstream request failed" }, 502);
    }
    return withCORS(response, request, env);
  },
};

async function route(request, env) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Max-Age": "86400",
      },
    });
  }
  if (request.method !== "GET") {
    throw new HTTPError(405, "method not allowed");
  }

  const url = new URL(request.url);
  const segments = pathSegments(url.pathname);

  if (segments[0] === "attestations" && segments.length === 4) {
    const [, owner, repo, digest] = segments;
    checkRepo(env, owner, repo);
    return attestations(env, owner, repo, digest, url.searchParams.get("predicate_type"));
  }

  if (segments[0] === "release" && segments.length >= 5) {
    const [, owner, repo] = segments;
    checkRepo(env, owner, repo);
    return releaseAsset(owner, repo, segments.slice(3, -1), segments.at(-1));
  }

  if (segments[0] === "repo" && segments.length === 3) {
    const [, owner, repo] = segments;
    checkRepo(env, owner, repo);
    return repository(env, owner, repo);
  }

  throw new HTTPError(404, "not found");
}

// repository tells where a repository is at: the name of its default
// branch, the commit at its head and the tag of its latest release. The
// last two are what a page that is given only a repository looks for a
// report of, and the branch is where a change to the repository is
// proposed. The commit or the tag is null when the repository has none:
// no commits yet, no release. The branch is null when its name is not one
// this proxy passes on.
async function repository(env, owner, repo) {
  const base = `${GITHUB_API}/repos/${owner}/${repo}`;
  const [info, head, release] = await Promise.all([
    fetch(base, { headers: apiHeaders(env) }),
    // With this media type the API answers with the hash alone.
    fetch(`${base}/commits/HEAD`, { headers: apiHeaders(env, "application/vnd.github.sha") }),
    fetch(`${base}/releases/latest`, { headers: apiHeaders(env) }),
  ]);

  // 404 says there is no such repository.
  if (!info.ok) {
    throw upstreamError(info);
  }
  const name = (await info.json()).default_branch;
  const branch = isRef(name) ? name : null;

  // An empty repository answers 409 for its head. Anything else that is
  // not a commit is an error.
  let commit = null;
  if (head.ok) {
    commit = (await head.text()).trim().toLowerCase();
    if (!COMMIT.test(commit)) {
      throw new HTTPError(502, "upstream returned an unusable commit");
    }
  } else if (head.status !== 409) {
    throw upstreamError(head);
  }

  // A repository with no release answers 404 for the latest.
  let tag = null;
  if (release.ok) {
    const name = (await release.json()).tag_name;
    if (isRef(name)) {
      tag = name;
    }
  } else if (release.status !== 404) {
    throw upstreamError(release);
  }

  // Short lived: the head of a branch moves.
  return json({ branch, head: commit, release: tag }, 200, { "Cache-Control": "public, max-age=60" });
}

// apiHeaders are those of a request to GitHub's API. The token only ever
// goes there.
function apiHeaders(env, accept = "application/vnd.github+json") {
  const headers = {
    "User-Agent": USER_AGENT,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }
  return headers;
}

// attestations lists the attestations GitHub stores for a digest and
// resolves each one's bundle. GitHub returns a bundle either inline or as a
// short-lived URL to a snappy-compressed blob; the latter is passed through
// base64-encoded in bundle_snappy for the page to decompress.
async function attestations(env, owner, repo, digest, predicateType) {
  if (!DIGEST.test(digest)) {
    throw new HTTPError(400, "invalid digest");
  }

  const api = new URL(`${GITHUB_API}/repos/${owner}/${repo}/attestations/${digest}`);
  api.searchParams.set("per_page", String(MAX_ATTESTATIONS));
  if (predicateType) {
    if (predicateType.length > MAX_PREDICATE_TYPE_LENGTH) {
      throw new HTTPError(400, "invalid predicate_type");
    }
    api.searchParams.set("predicate_type", predicateType);
  }

  const res = await fetch(api, { headers: apiHeaders(env) });
  if (!res.ok) {
    throw upstreamError(res);
  }
  const listing = await res.json();
  const entries = (listing.attestations ?? []).slice(0, MAX_ATTESTATIONS);

  return json(
    { attestations: await Promise.all(entries.map(resolveBundle)) },
    200,
    { "Cache-Control": "public, max-age=300" },
  );
}

async function resolveBundle(entry) {
  const out = {
    repository_id: entry.repository_id,
    initiator: entry.initiator,
    bundle: entry.bundle ?? null,
  };
  if (out.bundle || !entry.bundle_url) {
    return out;
  }

  const url = new URL(entry.bundle_url);
  if (url.protocol !== "https:") {
    throw new HTTPError(502, "upstream returned an unusable bundle url");
  }
  // The URL is pre-signed. The GitHub token must not travel with it.
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) {
    throw upstreamError(res);
  }
  out.bundle_snappy = base64(new Uint8Array(await res.arrayBuffer()));
  return out;
}

// releaseAsset streams a file attached to a public release. The tag may
// contain slashes, so it is every segment between the repo and the asset.
async function releaseAsset(owner, repo, tag, asset) {
  if (![...tag, asset].every((s) => REF_SEGMENT.test(s) && !isDots(s))) {
    throw new HTTPError(400, "invalid tag or asset name");
  }

  const path = [...tag, asset].map(encodeURIComponent).join("/");
  const res = await fetch(`${GITHUB}/${owner}/${repo}/releases/download/${path}`, {
    headers: { "User-Agent": USER_AGENT },
    redirect: "follow",
  });
  if (!res.ok) {
    throw upstreamError(res);
  }

  const length = res.headers.get("content-length");
  if (length === null || !(Number(length) <= MAX_ASSET_BYTES)) {
    await res.body?.cancel();
    throw new HTTPError(413, "asset too large");
  }

  // Never the upstream type: an HTML asset must not render on this origin.
  return new Response(res.body, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

function pathSegments(pathname) {
  try {
    return pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new HTTPError(400, "invalid path");
  }
}

function isDots(s) {
  return s === "." || s === "..";
}

// isRef tells if a name GitHub gave for a branch or a tag is one to pass
// on: segments of plain characters, none of them a step up a path.
function isRef(name) {
  return typeof name === "string" && name !== "" && name.split("/").every((s) => REF_SEGMENT.test(s) && !isDots(s));
}

function checkRepo(env, owner, repo) {
  if (!NAME.test(owner) || !NAME.test(repo) || isDots(owner) || isDots(repo)) {
    throw new HTTPError(400, "invalid repository");
  }
  const allowed = list(env.ALLOWED_REPOS).map((s) => s.toLowerCase());
  if (allowed.length === 0) {
    return;
  }
  const o = owner.toLowerCase();
  const full = `${o}/${repo.toLowerCase()}`;
  if (!allowed.includes(full) && !allowed.includes(`${o}/*`)) {
    throw new HTTPError(403, "repository not allowed");
  }
}

function upstreamError(res) {
  return res.status === 404
    ? new HTTPError(404, "not found upstream")
    : new HTTPError(502, `upstream responded ${res.status}`);
}

// withCORS allows any origin when ALLOWED_ORIGINS is unset. When it is set,
// a listed origin is echoed back and any other gets no header, which makes
// the browser refuse the response.
function withCORS(response, request, env) {
  const headers = new Headers(response.headers);
  const allowed = list(env.ALLOWED_ORIGINS);
  if (allowed.length === 0) {
    headers.set("Access-Control-Allow-Origin", "*");
  } else {
    headers.append("Vary", "Origin");
    const origin = request.headers.get("Origin");
    if (origin && allowed.includes(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
    }
  }
  return new Response(response.body, { status: response.status, headers });
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function list(value) {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function base64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
