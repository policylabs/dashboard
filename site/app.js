// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Renders a compliance report on the page and checks its signature. For
// now the report is the sample that ships with the site.
//
// The report is data from elsewhere: everything read from it goes into
// the page as text, never as markup.

import { TONES, groupNote, summarize, tally, verdict } from "./report.js";
import { describe, statementOf } from "./signature.js";
import { verify } from "./verifier.js";

const REPORT_URL = "sample/report.intoto.json";

const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  ok: "M1.5 6.5l3 3 6-7",
  bad: "M2 2l8 8M10 2l-8 8",
  warn: "M6 1.5v6M6 10v.5",
  unknown: "M2.5 6h7",
};

const main = document.getElementById("report");

load().catch((err) => {
  main.replaceChildren(h("p", { class: "wrap notice" }, `The report could not be shown: ${err.message}`));
});

async function load() {
  const res = await fetch(REPORT_URL);
  if (!res.ok) {
    throw new Error(`fetching it answered ${res.status}`);
  }
  const text = await res.text();
  const signature = h("div", { class: "signature", "aria-live": "polite" });
  showSignature(signature, null);

  // The report goes on the page first: the verifier is slow to arrive
  // and what it concludes is shown when it does.
  render(summarize(statementOf(JSON.parse(text))), signature);
  showSignature(signature, await verify(text).catch((err) => err));
}

// showSignature says in the element what is known of the signature.
function showSignature(el, result) {
  const { tone, title, signers, notes } = describe(result);
  el.className = `signature tone-${tone}`;
  el.replaceChildren(
    h("span", { class: "signature-mark" }, icon(tone, 14)),
    h(
      "div",
      { class: "signature-text" },
      h("p", { class: "signature-title" }, title),
      ...signers.map((s) =>
        h("p", {}, "Signed by ", h("span", { class: "mono" }, s.identity), ...s.details.map((d) => h("span", { class: "signature-detail" }, d))),
      ),
      ...notes.map((n) => h("p", { class: "signature-note" }, n)),
    ),
  );
}

function render(view, signature) {
  const all = view.groups.flatMap((g) => g.requirements);
  // Open on what most needs a look: the first requirement not met, then
  // the first that is anything but met.
  const first = all.find((r) => r.tone === "bad") ?? all.find((r) => r.tone !== "ok") ?? all[0];

  const panel = h("aside", { class: "panel", "aria-live": "polite" });
  const tiles = new Map();
  const select = (requirement) => {
    for (const [id, tile] of tiles) {
      tile.setAttribute("aria-pressed", String(id === requirement.id));
    }
    panel.replaceChildren(...detail(requirement));
  };

  main.replaceChildren(hero(view, signature), map(view, tiles, select, panel));
  if (first) {
    select(first);
  }
  footer(view);
  document.title = `${subjectName(view)} · Compliance report · PolicyLabs`;
}

function hero(view, signature) {
  const { tone, text } = verdict(view);
  const { counts } = view;
  const meta = [subjectDetail(view), view.timeChecked && `checked ${formatDate(view.timeChecked)}`];

  return h(
    "section",
    { id: "overview", class: "hero" },
    h(
      "div",
      { class: "wrap hero-inner" },
      h(
        "div",
        { class: "title" },
        h("p", { class: "eyebrow" }, "Security compliance report"),
        h("h1", {}, subjectName(view)),
        h("p", { class: "meta" }, meta.filter(Boolean).join(" · ")),
      ),
      h(
        "div",
        { class: "verdict" },
        h(
          "div",
          { class: "verdict-text" },
          h("span", { class: `badge tone-${tone}` }, icon(tone, 26)),
          h("div", {}, h("h2", {}, text), h("p", {}, tally(counts))),
        ),
        h("div", { class: "verdict-meter" }, meter(counts), legend(counts)),
        signature,
      ),
      h(
        "p",
        { class: "about" },
        `The ${view.framework.title} is a public checklist of security practices. Each result below is drawn from evidence about the project, published as attestations and checked against a policy.`,
      ),
    ),
  );
}

function meter(counts) {
  const order = ["ok", "warn", "bad", "unknown"];
  const label = order
    .filter((tone) => counts[tone] > 0)
    .map((tone) => `${counts[tone]} ${TONES[tone].toLowerCase()}`)
    .join(", ");
  const bar = h("div", { class: "meter", role: "img", "aria-label": label });
  for (const tone of order) {
    if (counts[tone] > 0) {
      const part = h("span", { class: `fill-${tone}` });
      part.style.flexGrow = String(counts[tone]);
      bar.append(part);
    }
  }
  return bar;
}

function legend(counts) {
  return h(
    "ul",
    { class: "legend" },
    ...["ok", "bad", "warn", "unknown"].map((tone) =>
      h("li", {}, h("span", { class: `dot fill-${tone}` }), `${counts[tone]} ${TONES[tone].toLowerCase()}`),
    ),
  );
}

function map(view, tiles, select, panel) {
  const rows = view.groups.map((group) => {
    const cells = group.requirements.map((r) => {
      const tile = h(
        "button",
        { type: "button", class: `tile tone-${r.tone}`, "aria-pressed": "false", "aria-label": `${r.id}, ${r.label}` },
        icon(r.tone, 12),
        r.shortId,
      );
      tile.addEventListener("click", () => select(r));
      tiles.set(r.id, tile);
      return tile;
    });
    return h(
      "div",
      { class: "group" },
      h("div", { class: "group-name" }, h("h3", {}, group.id || "Other"), cells.length > 0 && h("p", {}, groupNote(group))),
      h(
        "div",
        { class: "group-tiles" },
        ...(cells.length ? cells : [h("p", { class: "nothing" }, "Nothing asked at this level")]),
      ),
    );
  });

  return h(
    "div",
    { class: "wrap content" },
    h(
      "section",
      { class: "card requirements" },
      h(
        "div",
        { class: "card-head" },
        h("h2", {}, `All ${view.counts.total} requirements`),
        h("p", {}, "Select one to see what was found"),
      ),
      ...rows,
    ),
    panel,
  );
}

// detail returns what the panel shows of a requirement.
function detail(r) {
  const messages = r.assessments.flatMap((a) => a.messages);
  const evidence = unique(r.assessments.flatMap((a) => a.evidence.map((e) => e.name || e.predicateType)));
  const policies = unique(r.assessments.map((a) => a.policy));
  const signers = unique(r.assessments.flatMap((a) => a.signers));
  const times = r.assessments.map((a) => a.time).filter(Boolean);

  const facts = [
    ["Evidence", evidence.length ? evidence : ["None"]],
    ["Policy", policies.length ? policies : ["None"]],
    ["Signed by", signers.length ? signers : ["Signature not verified"]],
  ];
  if (times.length) {
    facts.push(["Checked", [formatDate(times[0])]]);
  }

  return [
    h(
      "div",
      { class: `panel-head tone-${r.tone}` },
      h("div", { class: "panel-status" }, h("span", {}, r.label), h("span", { class: "mono" }, r.id)),
      h("h2", {}, r.controlTitle || r.id),
    ),
    h(
      "div",
      { class: "panel-body" },
      r.text && block("The framework asks", [r.text]),
      block("What was found", found(r, messages)),
      h(
        "dl",
        { class: "facts" },
        ...facts.flatMap(([name, values]) => [h("dt", {}, name), h("dd", {}, ...values.map((v) => h("div", {}, v)))]),
      ),
    ),
  ];
}

// found says what the check found, in the words of the report when it
// has any.
function found(r, messages) {
  if (messages.length) {
    const note = r.tone === "warn" ? ["The policy is not enforced yet, so this does not count against the project."] : [];
    return [...messages, ...note];
  }
  if (r.assessments.some((a) => a.inconclusive)) {
    return ["The policy did not have the data it needed to decide."];
  }
  switch (r.tone) {
    case "ok":
      return ["The evidence satisfies the policy."];
    case "unknown":
      return ["No results were published for this requirement, so it could not be checked."];
    default:
      return ["The evidence does not satisfy the policy."];
  }
}

function block(title, paragraphs) {
  return h("div", { class: "block" }, h("h3", {}, title), ...paragraphs.map((p) => h("p", {}, p)));
}

function footer(view) {
  const parts = [
    view.checker.id && `Checked by ${[view.checker.id, view.checker.version].filter(Boolean).join(" ")}`,
    view.framework.id && `framework ${[view.framework.id, view.framework.version].filter(Boolean).join(" ")}`,
  ];
  document.getElementById("provenance").textContent = parts.filter(Boolean).join(" · ");
  document.getElementById("download").href = REPORT_URL;
  document.getElementById("evidence").hidden = false;
}

function subjectName(view) {
  return view.subject.name || shortDigest(view.subject.digest) || "Unnamed subject";
}

function subjectDetail(view) {
  return view.subject.name ? shortDigest(view.subject.digest) : "";
}

// shortDigest abbreviates a digest for reading: sha1:9f3c2ab…
function shortDigest(digest) {
  const [algo, value] = digest.split(":");
  return value ? `${algo}:${value.slice(0, 12)}…` : "";
}

function formatDate(date) {
  return date.toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" });
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function icon(tone, size) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[tone]);
  svg.append(path);
  return svg;
}

// h builds an element. Children are nodes or text; falsy ones are left out.
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, value);
  }
  el.append(...children.filter(Boolean));
  return el;
}
