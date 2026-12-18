// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Renders a compliance report on the page and checks its signature. The
// address of the page says which report: see source.js.
//
// The report is data from elsewhere: everything read from it goes into
// the page as text, never as markup.

import { TONES, about, groupNote, named, subjectName, summarize, tally, verdict } from "./report.js";
import { PROXY_URL } from "./config.js";
import { PLACES, reference } from "./home.js";
import { adviceFor, guidance, todo } from "./results.js";
import { describe, statementOf } from "./signature.js";
import { downloadURL, evidenceURL, fetchURL, label, noteURLs, parse, query, repository, resultsURL } from "./source.js";
import { bundles, jsonl, latestAmong, latestReport, noteBundles } from "./store.js";
import { frameworkNames, verify } from "./verifier.js";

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
  const source = parse(location.search);
  if (source.kind === "home") {
    showHome();
    return;
  }
  let text;
  let others = 0;
  // Every attestation kept with the report, when the source hands them
  // over together.
  let kept = null;
  if (source.kind === "note") {
    // A note has all there is of its commit.
    kept = noteBundles(await fetchNote(source));
    const latest = latestAmong(kept);
    text = latest.text;
    others = latest.count - 1;
  } else {
    text = await fetchReport(fetchURL(source, PROXY_URL));
    if (source.kind === "attestation") {
      // The store answers with every report of the digest.
      const latest = latestReport(parseJSON(text));
      text = latest.text;
      others = latest.count - 1;
    }
  }
  const signature = h("div", { class: "signature", "aria-live": "polite" });
  showSignature(signature, null);

  // The report goes on the page first: the verifier is slow to arrive
  // and what it concludes is shown when it does.
  const view = summarize(statementOf(parseJSON(text)));
  const showGuidance = render(view, { source, text, others, kept }, signature);

  // Neither waits for the other: the guidance is a fetch away, the
  // verifier much further.
  await Promise.all([
    verify(text).then(
      (result) => showSignature(signature, result),
      (err) => showSignature(signature, err),
    ),
    // Without the results the page says how things are, not what to do.
    loadGuidance(source, kept).then(showGuidance, () => {}),
    // Without the definition the parts of the framework keep their ids.
    loadNames(view).then(
      (names) => names && showNames(named(view, names), names.changed),
      () => {},
    ),
  ]);
}

// loadNames fetches the definition of the framework of a report and
// returns its names, or null when the report does not say where it is.
async function loadNames(view) {
  const { definition } = view.framework;
  return definition.uri ? frameworkNames(definition) : null;
}

// showNames puts the names of the framework where its ids were.
function showNames(view, changed) {
  main.querySelector(".verdict-text h2").textContent = verdict(view).text;
  main.querySelector(".about").textContent = about(view);
  for (const group of view.groups) {
    const heading = document.getElementById(`group-${group.id}`);
    if (heading && group.title) {
      heading.textContent = group.title;
    }
  }
  if (changed) {
    // The names are of the definition as it is now.
    document.getElementById("provenance").append(" · the framework definition has changed since the check");
  }
}

// showHome shows the page that asks which report to open: where it is
// kept, and what names it there.
function showHome() {
  document.body.classList.add("at-home");
  document.title = "Compliance reports · PolicyLabs";

  let place = PLACES[0];
  const input = h("input", {
    type: "text",
    class: "home-input mono",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "false",
    "aria-label": "The repository and what to look at in it",
    "aria-describedby": "home-hint home-error",
  });
  const hint = h("p", { id: "home-hint", class: "home-hint" });
  const error = h("p", { id: "home-error", class: "home-error", role: "alert" });

  const buttons = PLACES.map((p) => {
    const button = h("button", { type: "button", role: "radio", class: "home-place" }, p.label);
    button.addEventListener("click", () => {
      choose(p);
      input.focus();
    });
    return button;
  });
  const choose = (chosen) => {
    place = chosen;
    buttons.forEach((button, i) => button.setAttribute("aria-checked", String(PLACES[i] === chosen)));
    input.placeholder = chosen.placeholder;
    hint.textContent = chosen.hint;
    error.textContent = "";
  };

  const form = h(
    "form",
    { class: "home-form", novalidate: "" },
    h("div", { class: "home-field" }, input, h("button", { type: "submit", class: "home-open" }, "Open report")),
    h("div", { class: "home-places", role: "radiogroup", "aria-label": "Where the report is kept" }, ...buttons),
    hint,
    error,
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      location.assign(shareLink(reference(place.kind, input.value)));
    } catch (err) {
      error.textContent = err.message;
      input.focus();
    }
  });
  input.addEventListener("input", () => {
    error.textContent = "";
  });

  main.replaceChildren(
    h(
      "section",
      { class: "home" },
      h("h1", { class: "home-title" }, h("img", { src: "img/policylabs.svg", alt: "PolicyLabs", width: "490", height: "80" })),
      h("p", { class: "home-lead" }, "See how a project measures up against a security framework."),
      form,
      h("p", { class: "home-sample" }, h("a", { href: query({ kind: "sample" }) }, "See a sample report")),
    ),
  );
  choose(place);
  input.focus();
}

// loadGuidance fetches the results the report was drawn from and returns
// what their policies say to do, or null when the source has none.
async function loadGuidance(source, kept) {
  if (kept) {
    // The results are among what came with the report.
    return guidance(kept.map((text) => statementOf(parseJSON(text))));
  }
  const url = resultsURL(source, PROXY_URL);
  if (!url) {
    return null;
  }
  const fetched = parseJSON(await fetchReport(url));
  const attestations = source.kind === "attestation" ? bundles(fetched).map(parseJSON) : [fetched];
  return guidance(attestations.map(statementOf));
}

// fetchNote reads the git note of the commit of a source. A note is in one
// of two places, see noteURLs.
async function fetchNote(source) {
  const tries = await Promise.allSettled(noteURLs(source).map(fetchReport));
  const found = tries.find((t) => t.status === "fulfilled");
  if (found) {
    return found.value;
  }
  if (tries.every((t) => t.reason.message === NOTHING_THERE)) {
    throw new Error("the commit has no notes in the repository");
  }
  throw tries.find((t) => t.reason.message !== NOTHING_THERE).reason;
}

const NOTHING_THERE = "there is nothing at its address";

async function fetchReport(url) {
  let res;
  try {
    res = await fetch(url);
  } catch {
    // The browser does not say why: most often the address does not let
    // other sites read it.
    throw new Error("its address could not be read from this page");
  }
  if (!res.ok) {
    throw new Error(res.status === 404 ? NOTHING_THERE : `fetching it answered ${res.status}`);
  }
  return res.text();
}

function parseJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("what is at its address is not an attestation");
  }
}

// shareLink returns the address of this page for the report it shows.
function shareLink(source) {
  return new URL(query(source), location.origin + location.pathname).href;
}

// copyButton returns a button that copies the link to the report.
function copyButton(source) {
  const text = h("span", {}, "Copy link");
  const button = h(
    "button",
    { type: "button", class: "copy" },
    linkIcon(),
    text,
  );
  let reset;
  button.addEventListener("click", async () => {
    const link = shareLink(source);
    try {
      await navigator.clipboard.writeText(link);
      text.textContent = "Link copied";
    } catch {
      // No clipboard for this page: hand the link over to copy by hand.
      window.prompt("Copy the link to this report", link);
      return;
    }
    clearTimeout(reset);
    reset = setTimeout(() => {
      text.textContent = "Copy link";
    }, 2000);
  });
  return button;
}

function linkIcon() {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ["M6.5 9.5l3-3", "M7 4.5l1-1a3 3 0 014.5 4.5l-1 1", "M9 11.5l-1 1A3 3 0 013.5 8l1-1"]) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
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

function render(view, loaded, signature) {
  const all = view.groups.flatMap((g) => g.requirements);
  // Open on what most needs a look: the first requirement not met, then
  // the first that is anything but met.
  const first = all.find((r) => r.tone === "bad") ?? all.find((r) => r.tone !== "ok") ?? all[0];

  const panel = h("aside", { class: "panel", "aria-live": "polite" });
  const next = h("section", { id: "maintainers", class: "wrap next", hidden: "" });
  const tiles = new Map();
  let index = new Map();
  let selected = null;
  const select = (requirement) => {
    selected = requirement;
    for (const [id, tile] of tiles) {
      tile.setAttribute("aria-pressed", String(id === requirement.id));
    }
    panel.replaceChildren(...detail(requirement, adviceFor(requirement, index)));
  };

  main.replaceChildren(hero(view, loaded.source, signature), map(view, tiles, select, panel), next);
  if (first) {
    select(first);
  }
  footer(view, loaded);
  document.title = `${subjectName(view.subject, repository(loaded.source)).name} · Compliance report · PolicyLabs`;

  // What shows the guidance of the policies, once it arrives.
  return (found) => {
    if (!found) {
      return;
    }
    index = found;
    if (selected) {
      select(selected);
    }
    showTodo(next, todo(view, index), select);
  };
}

// showTodo lists for the maintainers what there is to do.
function showTodo(section, items, select) {
  if (items.length === 0) {
    return;
  }
  section.replaceChildren(
    h(
      "div",
      { class: "next-head" },
      h("h2", {}, "What to do next"),
      h("p", {}, "For the maintainers of the project: what stands between it and the framework, and what the policies suggest."),
    ),
    h(
      "ol",
      { class: "next-list" },
      ...items.map(({ requirement: r, advice }) => {
        const show = h("button", { type: "button", class: "next-id mono" }, r.shortId);
        show.addEventListener("click", () => {
          select(r);
          document.querySelector(".panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
        return h(
          "li",
          { class: `next-item tone-${r.tone}` },
          h("div", { class: "next-what" }, h("span", { class: "next-status" }, icon(r.tone, 12), r.label), show),
          h(
            "div",
            { class: "next-how" },
            h("h3", {}, r.controlTitle || r.id),
            ...(advice.length
              ? advice.flatMap((a) => [a.problem && h("p", { class: "next-problem" }, a.problem), a.fix && h("p", {}, a.fix)])
              : [h("p", { class: "next-problem" }, fallbackAdvice(r))]),
          ),
        );
      }),
    ),
  );
  section.hidden = false;
  document.getElementById("maintainers-tab").hidden = false;
}

// fallbackAdvice says what to do when the policies say nothing.
function fallbackAdvice(r) {
  return r.tone === "unknown"
    ? "Nothing was evaluated for this requirement. Publish evidence for it and a policy that checks it."
    : "The policy gives no guidance for this requirement.";
}

function hero(view, source, signature) {
  const { tone, text } = verdict(view);
  const { counts } = view;
  const subject = subjectName(view.subject, repository(source));
  const meta = [subject.detail, view.timeChecked && `checked ${formatDate(view.timeChecked)}`];

  return h(
    "section",
    { id: "overview", class: "hero" },
    h(
      "div",
      { class: "wrap hero-inner" },
      h(
        "div",
        { class: "title" },
        h(
          "div",
          { class: "title-text" },
          h("p", { class: "eyebrow" }, "Security compliance report"),
          h("h1", {}, subject.name),
          h("p", { class: "meta" }, meta.filter(Boolean).join(" · ")),
        ),
        copyButton(source),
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
      h("p", { class: "about" }, about(view)),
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
      h("div", { class: "group-name" }, h("h3", { id: `group-${group.id}` }, group.id || "Other"), cells.length > 0 && h("p", {}, groupNote(group))),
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
function detail(r, advice) {
  const messages = r.assessments.flatMap((a) => a.messages);
  const evidence = unique(r.assessments.flatMap((a) => a.evidence.map((e) => e.name || e.predicateType)));
  const policies = unique(r.assessments.map((a) => a.policy));
  const signers = unique(r.assessments.flatMap((a) => a.signers));
  const times = r.assessments.map((a) => a.time).filter(Boolean);
  // A policy can say what is wrong and not what to do about it
  const fixes = advice.map((a) => a.fix).filter(Boolean);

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
      fixes.length > 0 && block("What to do next", fixes),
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

function footer(view, { source, text, others, kept }) {
  const parts = [
    `Loaded from ${label(source)}`,
    others > 0 && `the latest of ${others + 1} reports`,
    view.checker.id && `Checked by ${[view.checker.id, view.checker.version].filter(Boolean).join(" ")}`,
    view.framework.id && `framework ${[view.framework.id, view.framework.version].filter(Boolean).join(" ")}`,
  ];
  document.getElementById("provenance").textContent = parts.filter(Boolean).join(" · ");
  // What has no address of its own is handed over from memory.
  const download = document.getElementById("download");
  download.href = downloadURL(source) || URL.createObjectURL(new Blob([text], { type: "application/json" }));
  download.download = downloadURL(source) ? "" : "compliance-report.sigstore.json";
  downloadAll(source, download, kept);
  document.getElementById("evidence").hidden = false;
}

// downloadAll offers every attestation the source has for the subject,
// when it has them: the report is then one of them, and its own download
// steps back.
function downloadAll(source, single, kept) {
  const url = kept ? "" : evidenceURL(source, PROXY_URL);
  if (!url && !kept) {
    return;
  }
  const button = document.getElementById("download-all");
  const note = document.getElementById("download-note");
  single.classList.add("quiet");
  button.hidden = false;

  if (kept) {
    // They came with the report.
    button.addEventListener("click", () => {
      save(kept.map((text) => `${text}\n`).join(""), `attestations-${source.commit.slice(0, 12)}.jsonl`);
      note.textContent = `${kept.length} ${kept.length === 1 ? "attestation" : "attestations"} downloaded.`;
    });
    return;
  }

  // Fetched when asked for: most readers never do.
  button.addEventListener("click", async () => {
    button.disabled = true;
    note.textContent = "Fetching the attestations…";
    try {
      const listing = parseJSON(await fetchReport(url));
      const count = bundles(listing).length;
      save(jsonl(listing), `attestations-${source.digest.replace(":", "-").slice(0, 17)}.jsonl`);
      // The proxy hands over one page of what the store has.
      note.textContent = `${count} ${count === 1 ? "attestation" : "attestations"} downloaded${count >= 30 ? ": the first 30 the store has" : ""}.`;
    } catch (err) {
      note.textContent = `They could not be downloaded: ${err.message}.`;
    } finally {
      button.disabled = false;
    }
  });
}

// save hands a file made in the page over to the reader.
function save(content, name) {
  const link = h("a", { href: URL.createObjectURL(new Blob([content], { type: "application/jsonl" })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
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
