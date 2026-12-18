// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Turns a compliance report attestation (predicate type PREDICATE_TYPE,
// defined in github.com/policylabs/compliance) into what the page shows.
// Nothing here touches the DOM, so it runs under node for the tests.

export const PREDICATE_TYPE = "https://policylabs.dev/compliance/report/v0";

// The four ways a requirement that was asked for can end, in the order
// the page lists them. Each status of the report maps to one.
export const TONES = {
  ok: "Met",
  warn: "Met, but not enforced",
  bad: "Not met",
  unknown: "Not checked",
};

const TONE_OF_STATUS = {
  PASS: "ok",
  SOFTFAIL: "warn",
  FAIL: "bad",
  NOT_EVALUATED: "unknown",
  // A control with no items of its own can be partial: some of it passed
  // and nothing evaluated the rest. It was not shown to be met.
  PARTIAL: "unknown",
};

// Not asked of the subject: these count neither for nor against it.
const NOT_ASKED = new Set(["NOT_APPLICABLE", "EXCLUDED"]);

// summarize reads the statement and returns the view of the report:
//
//   subject       { name, digest } of what was checked
//   framework     { id, title, version }
//   profile       the profile or level checked, "" when it is all of it
//   status        the status of the check, as the report has it
//   timeChecked   a Date, or null
//   checker       { id, version }
//   counts        { total, ok, warn, bad, unknown }
//   groups        [{ id, requirements: [...] }] one per class of the
//                 framework, in its order, including those that ask nothing
//   exclusions    [{ id, reason }] what was left out of the check
//
// It throws when the statement is not a compliance report.
export function summarize(statement) {
  const report = statement?.predicate;
  if (statement?.predicateType !== PREDICATE_TYPE || !report) {
    throw new Error("not a compliance report attestation");
  }

  const groups = [];
  const byClass = new Map();
  const counts = { total: 0, ok: 0, warn: 0, bad: 0, unknown: 0 };

  for (const control of report.controls ?? []) {
    const id = control.class ?? "";
    if (!byClass.has(id)) {
      byClass.set(id, { id, requirements: [] });
      groups.push(byClass.get(id));
    }
    for (const requirement of requirements(control)) {
      byClass.get(id).requirements.push(requirement);
      counts.total++;
      counts[requirement.tone]++;
    }
  }

  const time = report.timeChecked ? new Date(report.timeChecked) : null;
  return {
    subject: subject(statement),
    framework: {
      id: report.framework?.id ?? "",
      title: report.framework?.title ?? report.framework?.id ?? "",
      version: report.framework?.version ?? "",
      description: "",
      // Where the definition the subject was checked against is
      // published and its digests by algorithm, with the same of the
      // documents it was put together from: the files of one that is
      // split over a directory are among them.
      definition: {
        ...descriptor(report.framework?.definition),
        imports: (report.framework?.imports ?? []).map(descriptor),
      },
    },
    profileTitle: "",
    profile: report.profile ?? "",
    status: report.status ?? "",
    timeChecked: time && !Number.isNaN(time.getTime()) ? time : null,
    checker: { id: report.checker?.id ?? "", version: report.checker?.version ?? "" },
    counts,
    groups,
    exclusions: (report.parameters?.excluded ?? []).map((e) => ({
      id: e.id ?? "",
      reason: e.reason ?? "",
    })),
  };
}

// requirements returns what a control asks of the subject: its items, or
// the control itself when the framework gives it none.
function requirements(control) {
  const base = {
    controlId: control.id ?? "",
    controlTitle: clean(control.title),
    class: control.class ?? "",
  };
  const items = control.items ?? [];
  if (items.length === 0) {
    return NOT_ASKED.has(control.status)
      ? []
      : [requirement(base, control, control.assessments)];
  }
  return items
    .filter((item) => !NOT_ASKED.has(item.status))
    .map((item) =>
      // An item with no assessments of its own takes its status from
      // those of the control: they are what there is to show for it.
      requirement(base, item, item.inherited ? control.assessments : item.assessments),
    );
}

function requirement(base, entry, assessments) {
  const tone = TONE_OF_STATUS[entry.status] ?? "unknown";
  return {
    ...base,
    id: entry.id ?? "",
    shortId: shortId(entry.id ?? "", base.class),
    status: entry.status ?? "",
    tone,
    label: TONES[tone],
    text: clean(entry.text),
    inherited: Boolean(entry.inherited),
    assessments: (assessments ?? []).map(assessment),
  };
}

function assessment(a) {
  const time = a.time ? new Date(a.time) : null;
  return {
    status: a.status ?? "",
    policy: a.policy?.name ?? a.policy?.uri ?? "",
    messages: a.messages ?? [],
    guidance: a.guidance ?? [],
    inconclusive: Boolean(a.inconclusive),
    time: time && !Number.isNaN(time.getTime()) ? time : null,
    signers: a.source?.signers ?? [],
    evidence: (a.evidence ?? []).map((e) => ({
      name: e.attestation?.name ?? e.attestation?.uri ?? "",
      predicateType: e.predicateType ?? "",
      digest: digestOf(e.attestation?.digest),
    })),
  };
}

// The digests that are of a git commit.
const COMMIT = /^(sha1|gitCommit):([a-f0-9]{40})$/;

// subjectName names what was checked for a reader: { name, detail }, the
// detail being what else tells it apart. It takes the subject of the
// report and the repository the report was found in, as owner/name, when
// that is known. A commit reads as git names one: owner/name@9f3c2ab.
// With no name to go by, the subject is its digest.
export function subjectName(subject, repository = "") {
  const base = repository || subject.name;
  const short = shortDigest(subject.digest);
  if (!base) {
    return { name: short || "Unnamed subject", detail: "" };
  }
  const commit = COMMIT.exec(subject.digest);
  return { name: commit ? `${base}@${commit[2].slice(0, 7)}` : base, detail: short };
}

// shortDigest abbreviates a digest for reading: sha1:9f3c2ab41d7e…
function shortDigest(digest) {
  const [algo, value] = digest.split(":");
  return value ? `${algo}:${value.slice(0, 12)}…` : "";
}

function subject(statement) {
  const first = statement.subject?.[0] ?? {};
  return { name: first.name ?? "", uri: first.uri ?? "", digest: digestOf(first.digest) };
}

// digestOf returns one digest as "algo:value", preferring the strongest.
function digestOf(digests) {
  if (!digests) {
    return "";
  }
  for (const algo of ["sha512", "sha256", "gitCommit", "sha1"]) {
    if (digests[algo]) {
      return `${algo}:${digests[algo]}`;
    }
  }
  const [algo] = Object.keys(digests);
  return algo ? `${algo}:${digests[algo]}` : "";
}

// shortId drops what comes before the class in an identifier, so
// OSPS-AC-03.01 of class AC is shown as AC-03.01.
function shortId(id, cls) {
  const at = cls ? id.indexOf(`${cls}-`) : -1;
  return at > 0 ? id.slice(at) : id;
}

// clean joins the lines a framework wraps its text in.
function clean(text) {
  return (text ?? "").split(/\s+/).filter(Boolean).join(" ");
}

function descriptor(d) {
  return { uri: d?.uri ?? "", digest: d?.digest ?? {} };
}

// named returns a view with the names the definition of the framework
// gives its parts: { title, description, profiles, classes }, the last two
// as [{ id, title }]. A report names the profile and the classes by their
// ids alone. What the definition does not name keeps its id.
export function named(view, names) {
  const title = (list, id) => clean((list ?? []).find((n) => n.id === id)?.title);
  return {
    ...view,
    framework: {
      ...view.framework,
      title: clean(names.title) || view.framework.title,
      description: clean(names.description),
    },
    profileTitle: title(names.profiles, view.profile),
    groups: view.groups.map((group) => ({ ...group, title: title(names.classes, group.id) })),
  };
}

// about says what the framework is, in its own words when they are known,
// and where the results come from.
export function about(view) {
  const what = view.framework.description
    ? /[.!?]$/.test(view.framework.description)
      ? view.framework.description
      : `${view.framework.description}.`
    : `The ${view.framework.title} is a public checklist of security practices.`;
  return `${what} Each result below is drawn from evidence about the project, published as attestations and checked against a policy.`;
}

// verdict says in a sentence how the check ended.
export function verdict(view) {
  const profile = view.profileTitle || view.profile;
  const name = profile ? `${view.framework.title}, ${profile}` : view.framework.title;
  switch (view.status) {
    case "PASS":
      return { tone: "ok", text: `Meets the ${name}` };
    case "SOFTFAIL":
      return { tone: "warn", text: `Meets the ${name}, with requirements not yet enforced` };
    case "FAIL":
      return { tone: "bad", text: `Does not yet meet the ${name}` };
    case "INCOMPLETE":
      return { tone: "unknown", text: `Not fully checked against the ${name}` };
    case "NOT_APPLICABLE":
      return { tone: "unknown", text: `The ${name} asks nothing of this project` };
    default:
      return { tone: "unknown", text: `Not checked against the ${name}` };
  }
}

// tally says in words how the requirements ended.
export function tally(counts) {
  if (counts.total === 0) {
    return "No requirements were asked for.";
  }
  const first = `${counts.ok} of ${counts.total} ${plural(counts.total, "requirement")} ${counts.ok === 1 ? "is" : "are"} met.`;
  const rest = [
    [counts.bad, "not met"],
    [counts.warn, "met but not enforced"],
    [counts.unknown, "could not be checked"],
  ]
    .filter(([n]) => n > 0)
    .map(([n, what]) => {
      const verb = what === "could not be checked" ? "" : n === 1 ? "is " : "are ";
      return `${n} ${verb}${what}`;
    });
  if (rest.length === 0) {
    return first;
  }
  return `${first} ${sentence(rest)}.`;
}

// groupNote says how a class of the framework fared, in a few words.
export function groupNote(group) {
  const total = group.requirements.length;
  if (total === 0) {
    return "Nothing asked";
  }
  const met = group.requirements.filter((r) => r.tone === "ok").length;
  return met === total ? "All met" : `${met} of ${total} met`;
}

function sentence(parts) {
  if (parts.length === 1) {
    return parts[0];
  }
  return `${parts.slice(0, -1).join(", ")}${parts.length > 2 ? "," : ""} and ${parts.at(-1)}`;
}

function plural(n, word) {
  return n === 1 ? word : `${word}s`;
}
