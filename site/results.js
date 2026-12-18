// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// What to do about the requirements that are not met. A compliance report
// says how each requirement ended and, in a few words, why. What to do
// about it is in the results of the policy evaluations the report was
// drawn from: the guidance their policies give. This reads the two
// together. Nothing here touches the DOM or the network, so it runs under
// node for the tests.

// The predicate types of the results ampel attests: of a set of policies,
// and of one.
export const RESULT_SET_TYPE = "https://carabiner.dev/ampel/resultset/v0";
export const RESULT_TYPE = "https://carabiner.dev/ampel/result/v0";

// guidance indexes what the policies of some results attestations say to
// do when they fail, by the id of the policy. Statements that are not
// results are left out.
export function guidance(statements) {
  const index = new Map();
  for (const statement of statements) {
    for (const result of resultsOf(statement)) {
      const id = result?.policy?.id;
      if (!id) {
        continue;
      }
      const advice = (result.evalResults ?? [])
        .filter((e) => e?.error?.message || e?.error?.guidance)
        .map((e) => ({ problem: e.error.message ?? "", fix: e.error.guidance ?? "" }));
      if (advice.length > 0) {
        index.set(id, [...(index.get(id) ?? []), ...advice]);
      }
    }
  }
  return index;
}

function resultsOf(statement) {
  switch (statement?.predicateType) {
    case RESULT_SET_TYPE:
      return statement.predicate?.results ?? [];
    case RESULT_TYPE:
      return statement.predicate ? [statement.predicate] : [];
    default:
      return [];
  }
}

// adviceFor returns what the policies say to do about a requirement of the
// report: [{ problem, fix }], one for each thing that did not hold, with
// no duplicates. It is empty for a requirement that is met, and for one
// the results say nothing about.
export function adviceFor(requirement, index) {
  if (requirement.tone !== "bad" && requirement.tone !== "warn") {
    return [];
  }
  const seen = new Set();
  const advice = [];
  for (const assessment of requirement.assessments) {
    for (const item of index.get(assessment.policy) ?? []) {
      const key = `${item.problem}\n${item.fix}`;
      if (item.fix && !seen.has(key)) {
        seen.add(key);
        advice.push(item);
      }
    }
  }
  return advice;
}

// todo lists what there is to do for a subject to meet the framework: the
// requirements that are not met, then those met but not enforced, in the
// order of the report, each with its advice. Those not checked come last:
// what there is to do about them is to publish evidence.
export function todo(view, index) {
  const all = view.groups.flatMap((g) => g.requirements);
  return ["bad", "warn", "unknown"].flatMap((tone) =>
    all.filter((r) => r.tone === tone).map((requirement) => ({ requirement, advice: adviceFor(requirement, index) })),
  );
}
