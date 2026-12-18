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

The address of the page says which report it shows, so a link to the page
is a link to a report. The "Copy link" button of a report gives its link.

| Address | Report |
| --- | --- |
| `/` | The sample that ships with the site. |
| `/?url=URL` | The attestation at an https URL that lets other sites read it, as `raw.githubusercontent.com` does. |
| `/?repo=OWNER/REPO&release=TAG&asset=FILE` | A file attached to a GitHub release, read through the proxy. |
| `/?repo=OWNER/REPO&digest=ALGO:HEX` | The compliance report GitHub's attestation store has for a digest: the `sha1` of a commit, the `sha256` of a file. When it has several, the one checked last. Also through the proxy. |

GitHub serves release files and stored attestations without CORS headers,
so those go through the proxy: its address is `PROXY_URL` in `site/config.js`, empty until one is
deployed.

The attestation is a sigstore bundle, a DSSE envelope or a bare in-toto
statement whose predicate is a compliance report.

## What to do next

A report says how each requirement ended. What to do about one that is not
met is in the results of the policy evaluations the report was drawn from:
the guidance of their policies. When the page finds those results it shows
the guidance with each requirement and lists, for the maintainers of the
project, all there is to do.

It finds them for the sample, which ships with its results, and for a
report of the attestation store, which keeps the results by the same
digest. Nothing says where the results of a report at an address or in a
release are, so those show none.

## For auditors

The footer hands over the report attestation as it was loaded. For a
report of the attestation store it also offers every attestation the store
has for the same digest, in one file with a bundle a line: the evidence
the policies looked at, their results and the report. The proxy reads one
page of the store, so that is at most 30 of them.

## The sample report

With no report in its address, the page shows the one in `site/sample/`.
The project in it is made up, the report is real: `report.intoto.json` is
what `ampel compliance check` wrote for the results in
`results.intoto.json`, against maturity level 1 of the
[OSPS Baseline](https://github.com/ossf/security-baseline). To make both
again, with the Baseline's `OSPS-*.yaml` and `metadata.yaml` files in a
directory of their own:

```
hack/sample-results.py FRAMEWORK_DIR site/sample/results.intoto.json

ampel compliance check --format report --exit-code=false \
    --subject sha1:9f3c2ab41d7e5a60b8c1f2e3d4a5b6c7d8e9f0a1 \
    --framework-id OSPS --profile maturity-1 \
    FRAMEWORK_DIR site/sample/results.intoto.json > site/sample/report.intoto.json
```

## The verifier

`verifier/` is a Go module that checks the signature of an attestation and
tells who signed it, with [policylabs/signer](https://github.com/policylabs/signer).
It is compiled to WebAssembly for the page to run in the browser, so what
is shown as signed was verified by the reader and not by a server. The
dashboard is a viewer: it accepts any signer and shows who it is.

```
make wasm    # build site/verifier.wasm, with the wasm_exec.js it needs
make test    # the tests of the verifier, the site and the proxy
make lint    # golangci-lint, for the native build and for the browser's
make serve   # build and serve the site on localhost:8000
```

The built module is not committed: it is some 44 MB, 9 MB compressed.

## Deployment

The `site` workflow tests and lints every part of the repository and builds
the verifier, on pull requests and on main. On main it then publishes
`site/` to GitHub Pages. The repository's Pages source has to be set to
"GitHub Actions" for the deployment to be accepted.
