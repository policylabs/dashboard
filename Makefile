# SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
# SPDX-License-Identifier: Apache-2.0

GOROOT := $(shell go env GOROOT)

.PHONY: wasm
wasm: ## Build the verifier into the site
	cd verifier && GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o ../site/verifier.wasm .
	cp "$(GOROOT)/lib/wasm/wasm_exec.js" site/wasm_exec.js

.PHONY: dist
dist: wasm ## Put what is published of the site in dist/: all but its tests
	rm -rf dist
	cp -r site dist
	rm -f dist/*.test.js dist/package.json

.PHONY: test
test: ## Run every test
	cd verifier && go test ./...
	cd site && npm test
	cd proxy && npm test

.PHONY: lint
lint: ## Lint the verifier, as the native code and as what the browser runs
	cd verifier && golangci-lint run ./...
	cd verifier && GOOS=js GOARCH=wasm golangci-lint run ./...

.PHONY: serve
serve: wasm ## Build and serve the site on localhost:8000
	python3 -m http.server --directory site --bind 127.0.0.1 8000
