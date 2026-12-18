// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// What the page says about the signature of the attestation it shows, and
// how it reads the statement out of a signed one. Nothing here touches the
// DOM or the verifier, so it runs under node for the tests.

// statementOf returns the in-toto statement an attestation carries: the
// payload of a sigstore bundle or of a DSSE envelope, or the attestation
// itself when it is a bare statement.
//
// The page shows the statement while the verifier loads. It is the same
// payload the verifier then checks the signature of.
export function statementOf(attestation) {
  const envelope = attestation?.dsseEnvelope ?? attestation;
  if (typeof envelope?.payload !== "string") {
    return attestation;
  }
  const bytes = Uint8Array.from(atob(envelope.payload), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// The dashboard is a viewer: it names whoever signed and leaves the
// judgment to the reader.
const NO_JUDGMENT = "This page shows who signed the report. It does not judge whether to trust them.";

// describe says what to show for the signature:
//
//   tone     ok, warn, bad or unknown, as the outcomes of requirements
//   title    the one line that matters
//   signers  [{ identity, details }] who signed, when it verified
//   notes    what else there is to say
//
// It takes the result of the verifier, null while it is still working,
// or an Error when it concluded nothing: it could not be loaded, or what
// it was given is not an attestation it can read.
export function describe(result) {
  if (result === null) {
    return { tone: "unknown", title: "Checking the signature…", signers: [], notes: [] };
  }
  if (result instanceof Error) {
    return {
      tone: "warn",
      title: "The signature was not checked",
      signers: [],
      notes: [sentence(result.message)],
    };
  }

  switch (result.status) {
    case "VERIFIED":
      return {
        tone: "ok",
        title: "Signature verified in your browser",
        signers: (result.signers ?? []).map(signer),
        notes: [NO_JUDGMENT],
      };
    case "UNSIGNED":
      return {
        tone: "warn",
        title: "This report is not signed",
        signers: [],
        notes: ["Nobody answers for what it says."],
      };
    case "FAILED":
      return {
        tone: "bad",
        title: "The signature does not verify",
        signers: [],
        notes: ["The report may not be what was signed.", result.reason].filter(Boolean),
      };
    default:
      return {
        tone: "warn",
        title: "Signed, but the signature could not be checked",
        signers: [],
        notes: [result.reason].filter(Boolean),
      };
  }
}

// signer describes one signer: its identity, and what backs it.
function signer(s) {
  const details = [];
  if (s.issuer) {
    details.push(`Identity confirmed by ${host(s.issuer)}`);
  }
  if (s.repository) {
    details.push(`Source repository ${s.repository}`);
  }
  if (s.kind && s.kind !== "sigstore") {
    details.push(`Identified by ${s.kind === "key" ? "a key" : s.kind}`);
  }
  return { identity: s.identity || "An unnamed signer", details };
}

// sentence makes a sentence of the message of an error.
function sentence(message) {
  const text = message.trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}`;
}

function host(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
