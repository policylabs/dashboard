# dashboard
PolicyLabs' compliance dashboard

## Layout

- `site/` is the dashboard: static HTML, CSS and JavaScript with no build
  step, served as is. It renders a compliance report attestation (the
  predicate of [policylabs/compliance](https://github.com/policylabs/compliance))
  for people to read.
- `proxy/` is a Cloudflare Worker that hands the browser the attestations
  GitHub serves without CORS headers.

## Development

Build the verifier and serve the site on localhost:8000:

```
make serve
```

The page works without the verifier, from any static file server: it then
says that the signature was not checked.

Each of `site/` and `proxy/` runs its tests with `npm test`. They use
node's own test runner: there is nothing to install.

## Links to reports

With no report in its address the page is the home page, which asks for
one: where it is kept (the git notes of a commit, a GitHub release or
GitHub's attestation store) and what names it there, written
`owner/repo@ref` or pasted as the address of a page of GitHub.

The address of the page says which report it shows, so a link to the page
is a link to a report. The "Copy link" button of a report gives its link.

| Address | Report |
| --- | --- |
| `/` | None: the home page. |
| `/?sample` | The sample that ships with the site. |
| `/?repo=OWNER/REPO&note=COMMIT` | The compliance report in the git notes of a commit, by its full hash. When the note has several, the one checked last. Read from GitHub itself. |
| `/?url=URL` | The attestation at an https URL that lets other sites read it, as `raw.githubusercontent.com` does. |
| `/?repo=OWNER/REPO&release=TAG&asset=FILE` | A file attached to a GitHub release, read through the proxy. |
| `/?repo=OWNER/REPO&digest=ALGO:HEX` | The compliance report GitHub's attestation store has for a digest: the `sha1` of a commit, the `sha256` of a file. When it has several, the one checked last. Also through the proxy. |

GitHub serves release files and stored attestations without CORS headers,
so those go through the proxy: its address is `PROXY_URL` in
`site/config.js`. The proxy only answers the sites it was deployed for, so
those links do not work on a copy served from `localhost`.

The attestation is a sigstore bundle, a DSSE envelope or a bare in-toto
statement whose predicate is a compliance report.

## A repository with no report

When the page looks a repository up and finds no report, it offers the
workflow that writes them: the one this repository runs on itself, in
`.github/workflows/compliance.yaml`, which checks the repository against
the OSPS Baseline at every push to its default branch and pushes the
signed report to its attestation store.

The page holds no token and changes no repository. The offer is a link to
GitHub's own editor, on a new file in the default branch, with the path
and the workflow filled in. The reader commits it there as themselves: to
a new branch and a pull request or, with no right to write to the
repository, to a fork of it.

The workflow is written by `site/workflow.js`. It calls the reusable
workflow of [policylabs/actions](https://github.com/policylabs/actions) by
the hash of a commit, the same this repository's own workflow calls: a
test fails when the two differ, so both are moved together. The comment
after the hash names its version, which is what dependabot reads to move
the pin in a repository that took the workflow. Until a release of
`policylabs/actions` has the reusable workflow, that is `main`.

The offer needs the name of the default branch, which the proxy tells with
the rest of where a repository is at. It is not made when the proxy does
not say, or for a branch whose name is not plain enough to write in a
workflow and an address.

## What to do next

A report says how each requirement ended. What to do about one that is not
met is in the results of the policy evaluations the report was drawn from:
the guidance of their policies. When the page finds those results it shows
the guidance with each requirement and lists, for the maintainers of the
project, all there is to do.

It finds them for the sample, which ships with its results, for a report
of the attestation store, which keeps the results by the same digest, and
for one of the notes of a commit, which hold them beside the report.
Nothing says where the results of a report at an address or in a release
are, so those show none.

## The names of the framework

A report names the level it checked and the areas of the framework by
their ids alone (`maturity-1`, `AC`). It also says where the definition of
the framework is published, and its digest. The page fetches the
definition from there and shows the names it gives: the title of the
level, the titles of the areas and what the framework says it is.

The definition has to be at an https address that browsers may read from
other sites, as `raw.githubusercontent.com` is. It is one document, a
gemara control catalog or an OSCAL catalog or profile, or a gemara catalog
split over the files of a directory, as the OSPS Baseline is published.
The report lists the files of a split one among the imports of the
framework: the page fetches those published directly under the definition
and puts them together. When the definition cannot be read, or the report
names none, the ids stay. When what is published is no longer what
the digest says, the names are shown and the footer says the definition
changed since the check.

## For auditors

The footer hands over the report attestation as it was loaded. For a
report of the attestation store it also offers every attestation the store
has for the same digest, in one file with a bundle a line: the evidence
the policies looked at, their results and the report. The proxy reads one
page of the store, so that is at most 30 of them. For a report of the
notes of a commit it offers all the note holds.

## The sample report

At `/?sample` the page shows the report in `site/sample/`.
The project in it is made up, the report is real: `report.intoto.json` is
what `ampel compliance check` wrote for the results in
`results.intoto.json`, against maturity level 1 of the
[OSPS Baseline](https://github.com/ossf/security-baseline), as it is at
its `v2026.08.28` tag. To make both again, with the `OSPS-*.yaml` and
`metadata.yaml` files of the `baseline/` directory of that tag in a
directory of their own:

```
hack/sample-results.py FRAMEWORK_DIR site/sample/results.intoto.json

ampel compliance check --format report --exit-code=false \
    --subject sha1:9f3c2ab41d7e5a60b8c1f2e3d4a5b6c7d8e9f0a1 \
    --framework-id OSPS --profile maturity-1 \
    --framework-uri https://raw.githubusercontent.com/ossf/security-baseline/v2026.08.28/baseline/ \
    FRAMEWORK_DIR site/sample/results.intoto.json > site/sample/report.intoto.json
```

The report says where the Baseline is published, so the page fetches its
files from there for [the names of the framework](#the-names-of-the-framework).

## The verifier

`verifier/` is a Go module that checks the signature of an attestation and
tells who signed it, with [policylabs/signer](https://github.com/policylabs/signer).
It is compiled to WebAssembly for the page to run in the browser, so what
is shown as signed was verified by the reader and not by a server. The
dashboard is a viewer: it accepts any signer and shows who it is.

The module also reads framework definitions, with
[policylabs/compliance](https://github.com/policylabs/compliance), for the
names the page shows.

```
make wasm    # build site/verifier.wasm, with the wasm_exec.js it needs
make test    # the tests of the verifier, the site and the proxy
make lint    # golangci-lint, for the native build and for the browser's
make serve   # build and serve the site on localhost:8000
make dist    # put what is published in dist/: the site without its tests
```

The built module is not committed: it is some 44 MB, 9 MB compressed.

## Deployment

The `site` workflow tests and lints every part of the repository and builds
the verifier, on pull requests and on main. On main it then publishes
the site, without its tests, to GitHub Pages. The repository's Pages source has to be set to
"GitHub Actions" for the deployment to be accepted.
