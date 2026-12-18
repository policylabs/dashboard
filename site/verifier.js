// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Loads the verifier, the WebAssembly module built from ../verifier, and
// runs it: it checks signatures and reads framework definitions. The module is large, so it is fetched once, when first asked
// for, and never before the report is on the page.

const MODULE_URL = "verifier.wasm";
const RUNTIME_URL = "wasm_exec.js";

// How long the module has to define its function once it starts.
const START_TIMEOUT_MS = 10_000;

let loading = null;

// verify checks the signature of an attestation, given as the text it was
// fetched as. It resolves to the result of the verifier:
//
//   { status, reason, signers: [{ kind, identity, issuer, repository }], statement }
//
// It rejects when the verifier cannot be loaded, or when the text is not
// an attestation.
export function verify(text) {
  return call("verifyAttestation", text);
}

// frameworkNames fetches the definition of a framework from where it is
// published and resolves to what it calls the framework and its parts:
//
//   { title, description, profiles: [{ id, title }], classes: [{ id, title }], changed }
//
// It takes what a report says of the definition: { uri, digest, imports },
// the imports being the documents it was put together from, each with its
// own uri and digest. changed is set when what is published is no longer
// that definition. It rejects when the module cannot be loaded or the
// definition read.
export function frameworkNames(definition) {
  return call("loadFramework", JSON.stringify(definition));
}

// call runs a function of the module on strings and parses its answer.
async function call(name, ...args) {
  loading ??= load();
  try {
    await loading;
  } catch (err) {
    loading = null; // let a later call try again
    throw new Error(`the verifier could not be loaded: ${err.message}`);
  }
  try {
    return JSON.parse(await globalThis[name](...args));
  } catch (err) {
    // The module rejects with a string.
    throw err instanceof Error ? err : new Error(String(err));
  }
}

async function load() {
  if (typeof WebAssembly !== "object") {
    throw new Error("this browser does not run WebAssembly");
  }
  await script(RUNTIME_URL);
  const go = new globalThis.Go();

  const res = await fetch(MODULE_URL);
  if (!res.ok) {
    throw new Error(`fetching the verifier answered ${res.status}`);
  }
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), go.importObject);

  // The program never returns: it stays to answer calls.
  go.run(instance);

  const deadline = Date.now() + START_TIMEOUT_MS;
  // The last function the program defines.
  while (typeof globalThis.loadFramework !== "function") {
    if (Date.now() > deadline) {
      throw new Error("the verifier did not start");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// script loads a classic script: Go's runtime for WebAssembly is one.
function script(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.append(el);
  });
}
