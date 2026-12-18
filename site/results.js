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
//
// A set can also be made of groups of policies: a group checks one thing,
// a control of a framework, with one or more policies. A report then names
// the group and not its policies, so what the policies of a group say is
// also indexed by the id of the group. A group that failed before any of
// its policies ran, for want of the attestation it starts from, has only
// its own error to show.
export function guidance(statements) {
  const index = new Map();
  const add = (id, advice) => {
    if (id && advice.length > 0) {
      index.set(id, [...(index.get(id) ?? []), ...advice]);
    }
  };
  for (const statement of statements) {
    for (const result of resultsOf(statement)) {
      add(result?.policy?.id, adviceOf(result));
    }
    for (const group of groupsOf(statement)) {
      const results = (group?.evalResults ?? []).flatMap((block) => block?.results ?? []);
      const advice = results.flatMap(adviceOf);
      for (const result of results) {
        add(result?.policy?.id, adviceOf(result));
      }
      // The error of a group is a message and its guidance. It was once a
      // string, under another name: results written then are still read.
      const problem = group?.error?.message ?? group?.Error ?? "";
      if (advice.length === 0 && group?.status !== "PASS" && problem) {
        advice.push({ problem, fix: group?.error?.guidance ?? "" });
      }
      add(group?.group?.id, advice);
    }
  }
  return index;
}

// adviceOf returns what the result of a policy says about what did not
// hold: [{ problem, fix }].
function adviceOf(result) {
  return (result?.evalResults ?? [])
    .filter((e) => e?.error?.message || e?.error?.guidance)
    .map((e) => ({ problem: e.error.message ?? "", fix: e.error.guidance ?? "" }));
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

function groupsOf(statement) {
  return statement?.predicateType === RESULT_SET_TYPE ? (statement.predicate?.groups ?? []) : [];
}

// adviceFor returns what there is to do about a requirement of the report:
// [{ problem, fix }], one for each thing that did not hold, with no
// duplicates. The fix is empty when all that is known is what is wrong, and
// the problem when a fix is not about one thing. It is empty for a
// requirement that is met, and for one nothing is said about.
//
// The report itself says what to do when the checker that wrote it carried
// the guidance over: for something made of several policies, that guidance
// was written knowing how they combine, so it is the one to show. The
// results still say what was wrong: their problems are kept, with their
// own fix only when the report gives the same one. A report with no
// guidance leaves it all to the results.
export function adviceFor(requirement, index) {
  if (requirement.tone !== "bad" && requirement.tone !== "warn") {
    return [];
  }
  const seen = new Set();
  const advice = [];
  const add = (problem, fix) => {
    const key = `${problem}\n${fix}`;
    if ((problem || fix) && !seen.has(key)) {
      seen.add(key);
      advice.push({ problem, fix });
    }
  };
  const fromResults = requirement.assessments.flatMap((a) => index.get(a.policy) ?? []);
  const fromReport = [...new Set(requirement.assessments.flatMap((a) => a.guidance ?? []).filter(Boolean))];
  if (fromReport.length === 0) {
    fromResults.forEach((item) => add(item.problem, item.fix));
    return advice;
  }

  const paired = new Set();
  for (const item of fromResults) {
    if (fromReport.includes(item.fix)) {
      paired.add(item.fix);
      add(item.problem, item.fix);
    } else if (!advice.some((a) => a.problem === item.problem)) {
      add(item.problem, "");
    }
  }
  fromReport.filter((fix) => !paired.has(fix)).forEach((fix) => add("", fix));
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
