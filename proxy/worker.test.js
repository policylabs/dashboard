// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import worker from "./worker.js";

const DIGEST = `sha256:${"a".repeat(64)}`;
const BLOB = "https://blobs.example/attestations/1.json.sn?sig=abc";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

// stubFetch replaces fetch with handler and returns the calls it received.
function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const call = { url: String(input), headers: new Headers(init.headers) };
    calls.push(call);
    return handler(call);
  };
  return calls;
}

function get(path, { env, origin, method = "GET" } = {}) {
  const headers = origin ? { Origin: origin } : {};
  return worker.fetch(new Request(`https://proxy.example${path}`, { method, headers }), env);
}

function listing(...attestations) {
  return Response.json({ attestations });
}

test("attestations: resolves bundle urls and keeps inline bundles", async () => {
  const calls = stubFetch(({ url }) =>
    url === BLOB
      ? new Response(new Uint8Array([1, 2, 3]))
      : listing(
          { repository_id: 7, initiator: "github", bundle: null, bundle_url: BLOB },
          { repository_id: 7, initiator: "user", bundle: { mediaType: "x" }, bundle_url: BLOB },
        ),
  );

  const res = await get(`/attestations/acme/widget/${DIGEST}`);

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(await res.json(), {
    attestations: [
      { repository_id: 7, initiator: "github", bundle: null, bundle_snappy: "AQID" },
      { repository_id: 7, initiator: "user", bundle: { mediaType: "x" } },
    ],
  });
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].url,
    `https://api.github.com/repos/acme/widget/attestations/${DIGEST}?per_page=30`,
  );
});

test("attestations: token goes to the API and not to the bundle host", async () => {
  const calls = stubFetch(({ url }) =>
    url === BLOB ? new Response("x") : listing({ bundle: null, bundle_url: BLOB }),
  );

  await get(`/attestations/acme/widget/${DIGEST}`, { env: { GITHUB_TOKEN: "s3cret" } });

  assert.equal(calls[0].headers.get("Authorization"), "Bearer s3cret");
  assert.equal(calls[1].headers.get("Authorization"), null);
});

test("attestations: forwards predicate_type", async () => {
  const calls = stubFetch(() => listing());

  await get(`/attestations/acme/widget/${DIGEST}?predicate_type=https://example.com/p/v1`);

  assert.equal(
    new URL(calls[0].url).searchParams.get("predicate_type"),
    "https://example.com/p/v1",
  );
});

test("attestations: takes the digest of a commit", async () => {
  const calls = stubFetch(() => listing());
  const commit = `sha1:${"b".repeat(40)}`;

  const res = await get(`/attestations/acme/widget/${commit}`);

  assert.equal(res.status, 200);
  assert.equal(calls[0].url, `https://api.github.com/repos/acme/widget/attestations/${commit}?per_page=30`);
});

test("attestations: rejects a malformed digest without calling upstream", async () => {
  const calls = stubFetch(() => listing());

  for (const digest of ["sha256:abc", `sha1:${"a".repeat(64)}`, `md5:${"a".repeat(32)}`, "a".repeat(40)]) {
    const res = await get(`/attestations/acme/widget/${digest}`);
    assert.equal(res.status, 400, digest);
  }
  assert.equal(calls.length, 0);
});

test("attestations: refuses a non-https bundle url", async () => {
  stubFetch(() => listing({ bundle: null, bundle_url: "http://blobs.example/1" }));

  const res = await get(`/attestations/acme/widget/${DIGEST}`);

  assert.equal(res.status, 502);
});

test("upstream errors: 404 passes through, others become 502", async () => {
  stubFetch(() => new Response("nope", { status: 404 }));
  assert.equal((await get(`/attestations/acme/widget/${DIGEST}`)).status, 404);

  stubFetch(() => new Response("limited", { status: 403 }));
  const res = await get(`/attestations/acme/widget/${DIGEST}`);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "upstream responded 403" });

  stubFetch(() => {
    throw new TypeError("network down");
  });
  assert.equal((await get(`/attestations/acme/widget/${DIGEST}`)).status, 502);
});

test("release: streams the asset as an opaque download", async () => {
  const calls = stubFetch(
    () =>
      new Response("<html>", {
        headers: { "Content-Type": "text/html", "Content-Length": "6" },
      }),
  );

  const res = await get("/release/acme/widget/release/v1.2.3/results.intoto.jsonl");

  assert.equal(res.status, 200);
  assert.equal(await res.text(), "<html>");
  assert.equal(res.headers.get("Content-Type"), "application/octet-stream");
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(
    calls[0].url,
    "https://github.com/acme/widget/releases/download/release/v1.2.3/results.intoto.jsonl",
  );
});

test("release: refuses assets that are too large or of unknown size", async () => {
  stubFetch(() => new Response("x", { headers: { "Content-Length": String(6 * 1024 * 1024) } }));
  assert.equal((await get("/release/acme/widget/v1/big.bin")).status, 413);

  stubFetch(() => new Response("x"));
  assert.equal((await get("/release/acme/widget/v1/unknown.bin")).status, 413);
});

test("rejects names that could reshape the upstream path", async () => {
  const calls = stubFetch(() => listing());

  for (const path of [
    `/attestations/acme%2Fother/widget/${DIGEST}`,
    `/attestations/acme/wid%3Fget/${DIGEST}`,
    "/release/acme/widget/v1/a%2Fb",
    "/release/acme/widget/%2E%2E%2Fx/asset",
    "/release/acme/widget/v1/%zz",
  ]) {
    const res = await get(path);
    assert.ok([400, 404].includes(res.status), `${path} -> ${res.status}`);
  }
  assert.equal(calls.length, 0);
});

test("ALLOWED_REPOS limits which repositories are proxied", async () => {
  const env = { ALLOWED_REPOS: "acme/widget, PolicyLabs/*" };
  const calls = stubFetch(() => listing());

  assert.equal((await get(`/attestations/acme/widget/${DIGEST}`, { env })).status, 200);
  assert.equal((await get(`/attestations/policylabs/any/${DIGEST}`, { env })).status, 200);
  assert.equal((await get(`/attestations/acme/other/${DIGEST}`, { env })).status, 403);
  assert.equal(calls.length, 2);
});

test("ALLOWED_ORIGINS echoes a listed origin and omits the header otherwise", async () => {
  const env = { ALLOWED_ORIGINS: "https://policylabs.github.io" };
  stubFetch(() => listing());
  const path = `/attestations/acme/widget/${DIGEST}`;

  const ok = await get(path, { env, origin: "https://policylabs.github.io" });
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "https://policylabs.github.io");
  assert.equal(ok.headers.get("Vary"), "Origin");

  const other = await get(path, { env, origin: "https://evil.example" });
  assert.equal(other.headers.get("Access-Control-Allow-Origin"), null);
});

test("methods and unknown routes", async () => {
  const calls = stubFetch(() => listing());

  const preflight = await get("/anything", { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "*");

  assert.equal((await get(`/attestations/acme/widget/${DIGEST}`, { method: "POST" })).status, 405);
  assert.equal((await get("/")).status, 404);
  assert.equal((await get("/attestations/acme/widget")).status, 404);
  assert.equal(calls.length, 0);
});

const HEAD = "5d0c1f2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d";

// repoUpstream answers as GitHub's API does for a repository, for the
// head of its default branch and for its latest release.
function repoUpstream({
  info = Response.json({ default_branch: "main" }),
  head = new Response(`${HEAD}\n`),
  release = Response.json({ tag_name: "v1.2.3" }),
} = {}) {
  return ({ url }) => {
    if (url.endsWith("/commits/HEAD")) return head;
    if (url.endsWith("/releases/latest")) return release;
    return info;
  };
}

test("repo: tells the default branch, the head commit and the latest release", async () => {
  const calls = stubFetch(repoUpstream());

  const res = await get("/repo/acme/widget", { env: { GITHUB_TOKEN: "s3cret" } });

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { branch: "main", head: HEAD, release: "v1.2.3" });
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(calls.map((c) => c.url).sort(), [
    "https://api.github.com/repos/acme/widget",
    "https://api.github.com/repos/acme/widget/commits/HEAD",
    "https://api.github.com/repos/acme/widget/releases/latest",
  ]);
  // The hash alone is asked for, and every request carries the token
  const head = calls.find((c) => c.url.endsWith("/commits/HEAD"));
  assert.equal(head.headers.get("Accept"), "application/vnd.github.sha");
  assert.ok(calls.every((c) => c.headers.get("Authorization") === "Bearer s3cret"));
});

test("repo: a repository with no release, or with no commits, has none", async () => {
  stubFetch(repoUpstream({ release: new Response("", { status: 404 }) }));
  assert.deepEqual(await (await get("/repo/acme/widget")).json(), { branch: "main", head: HEAD, release: null });

  // An empty repository still has a default branch
  stubFetch(repoUpstream({ head: new Response("", { status: 409 }), release: new Response("", { status: 404 }) }));
  assert.deepEqual(await (await get("/repo/acme/widget")).json(), { branch: "main", head: null, release: null });
});

test("repo: no such repository is not found, other failures are upstream's", async () => {
  const gone = () => new Response("", { status: 404 });
  stubFetch(repoUpstream({ info: gone(), head: gone(), release: gone() }));
  assert.equal((await get("/repo/acme/nope")).status, 404);

  stubFetch(repoUpstream({ info: new Response("", { status: 403 }) }));
  assert.equal((await get("/repo/acme/widget")).status, 502);

  stubFetch(repoUpstream({ head: new Response("", { status: 403 }) }));
  assert.equal((await get("/repo/acme/widget")).status, 502);

  stubFetch(repoUpstream({ release: new Response("", { status: 500 }) }));
  assert.equal((await get("/repo/acme/widget")).status, 502);
});

test("repo: what upstream says is checked before it is passed on", async () => {
  stubFetch(repoUpstream({ head: new Response("<html>not a hash</html>") }));
  assert.equal((await get("/repo/acme/widget")).status, 502);

  // A tag that could not be a path of the release route is left out
  stubFetch(repoUpstream({ release: Response.json({ tag_name: "../etc" }) }));
  assert.deepEqual(await (await get("/repo/acme/widget")).json(), { branch: "main", head: HEAD, release: null });

  // So is a branch whose name could not be part of an address, or none
  stubFetch(repoUpstream({ info: Response.json({ default_branch: "a b?c" }) }));
  assert.deepEqual(await (await get("/repo/acme/widget")).json(), { branch: null, head: HEAD, release: "v1.2.3" });
  stubFetch(repoUpstream({ info: Response.json({}) }));
  assert.deepEqual(await (await get("/repo/acme/widget")).json(), { branch: null, head: HEAD, release: "v1.2.3" });

  // A branch may have slashes in its name
  stubFetch(repoUpstream({ info: Response.json({ default_branch: "release/1.x" }) }));
  assert.equal((await (await get("/repo/acme/widget")).json()).branch, "release/1.x");
});

test("repo: refuses bad names and repositories not allowed, without calling upstream", async () => {
  const calls = stubFetch(repoUpstream());

  assert.equal((await get("/repo/acme/wid%20get")).status, 400);
  assert.equal((await get("/repo/acme/widget/extra")).status, 404);
  assert.equal((await get("/repo/acme/widget", { env: { ALLOWED_REPOS: "other/*" } })).status, 403);
  assert.equal(calls.length, 0);
});
