// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// The workflow a repository runs to have reports for the page to show,
// and the link that proposes it to one that has none. The page holds no
// token and changes no repository: the link opens GitHub's own editor on
// a new file with the workflow written in, for the reader to commit as
// themselves, to a branch and a pull request or, with no right to write,
// to a fork. Nothing here touches the DOM or the network, so it runs
// under node for the tests.

// Where the workflow goes in a repository.
export const WORKFLOW_PATH = ".github/workflows/compliance.yaml";

// The reusable workflow the one proposed calls, and the commit of it that
// is called: the same the dashboard runs on itself, see
// ../.github/workflows/compliance.yaml. A test holds the two together.
//
// TODO: Name the tag once a release of policylabs/actions has the
// workflow. The version is the comment after the commit, which is what
// dependabot reads to move both to the next release.
const REUSABLE = "policylabs/actions/.github/workflows/osps-baseline.yaml";
export const REUSABLE_REF = "eba8fb2bbc327c2d00c9e10a98a30b32880a21d6";
const REUSABLE_VERSION = "main";

// PROPOSAL is what the page says to offer the workflow to a repository
// it found no report for.
export const PROPOSAL = {
  title: "Start reporting",
  lead: "A workflow checks the repository against the OSPS Baseline at every push to its default branch and keeps the signed report in its attestation store, for this page to show.",
  action: "Add the workflow on GitHub",
  // For a reader who has not named the repository yet.
  ask: "The repository to add the workflow to",
  looking: "Looking the repository up…",
  hint: "GitHub opens its editor with the workflow written in, for you to commit as a pull request. This page changes nothing in the repository.",
};

const NAME = /^[\w.-]+$/;
const REF_SEGMENT = /^[\w.+~@-]+$/;

// workflow returns the workflow for a repository whose default branch is
// the one named: it runs at every push to it. It is empty when the name
// is not one to write in a workflow.
export function workflow(branch) {
  if (!isRef(branch)) {
    return "";
  }
  // A filter of branches is a pattern, where a + repeats what is before
  // it. No other character of a name let through means anything there,
  // or to YAML between single quotes.
  const pattern = `'${branch.replaceAll("+", "\\+")}'`;
  return `---
name: compliance

# Tells how the repository stands against the OSPS Baseline, at every push
# to its default branch: the evidence about the repository is gathered and
# evaluated, and the compliance report that comes out is signed and pushed
# to the attestation store of the repository. The job links to the report
# in its summary.
on:
  push:
    branches:
      - ${pattern}

permissions: {}

jobs:
  osps-baseline:
    permissions:
      id-token: write     # To sign the attestations keyless
      attestations: write # To push the results and the report to the attestation store
      contents: read
      actions: read       # Asked for by the workflow, to read other workflow runs
    uses: ${REUSABLE}@${REUSABLE_REF} # ${REUSABLE_VERSION}
    with:
      # The name of the workflow that computes the SLSA source provenance
      # of the repository, when it has one
      slsa-source-workflow: ''
`;
}

// proposeURL returns the address that proposes the workflow to a
// repository: GitHub's editor, on a new file in its default branch, with
// the path and the workflow filled in. It is empty when the branch is not
// known, or its name not one to make an address of.
export function proposeURL(source, branch) {
  const text = workflow(branch);
  if (text === "" || !isName(source?.owner) || !isName(source?.repo)) {
    return "";
  }
  const ref = branch.split("/").map(encodeURIComponent).join("/");
  // Encoded by hand: URLSearchParams writes a space as a +, which is not
  // what every reader of an address takes for one.
  const query = `filename=${encodeURIComponent(WORKFLOW_PATH)}&value=${encodeURIComponent(text)}`;
  return `https://github.com/${source.owner}/${source.repo}/new/${ref}?${query}`;
}

function isName(s) {
  return typeof s === "string" && NAME.test(s) && s !== "." && s !== "..";
}

function isRef(name) {
  return (
    typeof name === "string" &&
    name !== "" &&
    name.split("/").every((s) => REF_SEGMENT.test(s) && s !== "." && s !== "..")
  );
}
