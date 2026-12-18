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

Serve the site from any static file server and open it:

```
python3 -m http.server --directory site 8000
```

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
