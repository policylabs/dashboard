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

## The sample report

Until the dashboard fetches reports, it shows the one in `site/sample/`.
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
