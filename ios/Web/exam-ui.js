// Exam-style question screen. Used by exam.html (?mode=gate#<url> or ?mode=practice) and
// newtab.html (data-mode="newtab"), and the phone web app (data-mode="phone"). Answers are graded in the background; the page only learns
// the right answers after the whole set is submitted, like a real test.
const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return node;
};
const send = (message) => chrome.runtime.sendMessage(message);

const SECTION_NAMES = { quant: "Quantitative Reasoning", verbal: "Verbal Reasoning", di: "Data Insights" };
const REASONS = [
  ["concept", "Didn't know the concept"],
  ["trap", "Fell for the trap"],
  ["misread", "Misread the question"],
  ["calculation", "Calculation slip"],
  ["rushed", "Rushed or guessed"],
];

const params = new URLSearchParams(location.search);
const MODE = document.body.dataset.mode || params.get("mode") || "practice";
const TARGET = location.hash.slice(1);

let set = null; // examStart response
let index = 0;
let shownAt = 0;
let clockTimer = null;

// ---- small helpers ----

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Paragraphs, with [B1]..[/B1] style markers shown in bold (boldface questions).
function richText(text) {
  const box = el("div", { class: "xpassage" });
  for (const para of String(text).split(/\n\n+/)) {
    const p = el("p");
    const parts = para.split(/\[(\/?)B\d\]/);
    let bold = false;
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 1) {
        bold = parts[i] !== "/";
        continue;
      }
      if (parts[i]) p.append(bold ? el("b", { text: parts[i] }) : document.createTextNode(parts[i]));
    }
    box.append(p);
  }
  return box;
}

function layout({ section, format, note, body, buttons }) {
  document.body.textContent = "";
  const right = el("div", { class: "xright" });
  if (set && MODE !== "done") {
    right.append(el("span", { class: "xclock", id: "clock", text: "" }), el("span", { id: "count", text: "" }));
  }
  document.body.append(
    el("header", { class: "xbar" }, el("div", { class: "xsection", text: section || "GMAT practice" }), right),
    el("div", { class: "xsub" }, el("span", { text: format || "" }), el("span", { class: "xgate", text: note || "" })),
    el("main", { class: "xmain" }, body),
    el("footer", { class: "xfoot" }, ...(buttons || []))
  );
}

function gateNote() {
  if (!set) return "";
  if (MODE === "newtab") return "New tab: answer one question to search";
  if (MODE === "practice") return "Practice set";
  if (MODE === "phone") return "One question, then back to what you were doing";
  const site = set.domain || hostOf(TARGET);
  return set.tier === "fun"
    ? `${site}: get all ${set.questions.length} right to open it for ${set.unlockMinutes} min`
    : `${site}: answer correctly to open it for ${set.unlockMinutes} min`;
}

// ---- exhibits ----

function tableEl(table, { sortable = false } = {}) {
  const wrap = el("div");
  let rows = table.rows.map((r) => [...r]);
  const render = () => {
    const t = el(
      "table",
      { class: "xtable" },
      el("thead", {}, el("tr", {}, table.headers.map((h) => el("th", { text: h })))),
      el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", { text: c })))))
    );
    const old = $("table", wrap);
    if (old) old.replaceWith(t);
    else wrap.append(t);
  };
  if (sortable) {
    const select = el("select", {}, el("option", { value: "", text: "Select..." }), table.headers.map((h, i) => el("option", { value: i, text: h })));
    select.addEventListener("change", () => {
      const i = Number(select.value);
      if (select.value === "") return;
      const num = (v) => Number(String(v).replace(/[^0-9.-]/g, ""));
      rows.sort((a, b) => (isNaN(num(a[i])) || isNaN(num(b[i])) ? String(a[i]).localeCompare(String(b[i])) : num(a[i]) - num(b[i])));
      render();
    });
    wrap.append(el("div", { class: "xsort" }, "Sort by ", select));
  }
  render();
  return wrap;
}

function chartEl(chart) {
  const W = 560, H = 280, L = 48, R = 16, T = 30, B = 40;
  const series = chart.series || [{ name: "", values: chart.values }];
  const showValues = chart.showValues !== false;
  const all = series.flatMap((s) => s.values);
  const max = Math.ceil(Math.max(...all) * 1.1 / 10) * 10 || 10;
  const plotW = W - L - R, plotH = H - T - B;
  const x = (i) => L + (plotW / chart.labels.length) * (i + 0.5);
  const y = (v) => T + plotH - (v / max) * plotH;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", W);
  svg.setAttribute("class", "xchart");
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    svg.append(n);
    return n;
  };
  add("text", { x: W / 2, y: 18, "text-anchor": "middle", "font-size": 13, "font-weight": "bold" }, chart.title);
  for (let k = 0; k <= 5; k++) {
    const v = (max / 5) * k;
    add("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "#e2e8ee" });
    add("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", "font-size": 11, fill: "#4a5a6a" }, Math.round(v));
  }
  add("line", { x1: L, x2: W - R, y1: y(0), y2: y(0), stroke: "#4a5a6a" });
  chart.labels.forEach((lab, i) => add("text", { x: x(i), y: H - B + 18, "text-anchor": "middle", "font-size": 12 }, lab));
  const colors = ["#1e3a5f", "#d07a2a"];
  if (chart.type === "bar") {
    const bw = (plotW / chart.labels.length) * 0.55;
    series[0].values.forEach((v, i) => {
      add("rect", { x: x(i) - bw / 2, y: y(v), width: bw, height: y(0) - y(v), fill: colors[0] });
      if (showValues) add("text", { x: x(i), y: y(v) - 5, "text-anchor": "middle", "font-size": 11, fill: "#1e2a36" }, v);
    });
  } else {
    series.forEach((s, si) => {
      add("polyline", { points: s.values.map((v, i) => `${x(i)},${y(v)}`).join(" "), fill: "none", stroke: colors[si], "stroke-width": 2.5 });
      s.values.forEach((v, i) => {
        add("circle", { cx: x(i), cy: y(v), r: 4, fill: colors[si] });
        // Second series labels go below its points so two lines don't collide.
        if (showValues) add("text", { x: x(i), y: si === 0 ? y(v) - 8 : y(v) + 16, "text-anchor": "middle", "font-size": 11, fill: colors[si] }, v);
      });
    });
    if (series.length > 1) {
      series.forEach((s, si) => {
        add("rect", { x: L + 10 + si * 110, y: T - 4, width: 12, height: 4, fill: colors[si] });
        add("text", { x: L + 28 + si * 110, y: T, "font-size": 12 }, s.label || `Product ${s.name}`);
      });
    }
  }
  return svg;
}

function sourcesEl(sources) {
  const wrap = el("div");
  const tabs = el("div", { class: "xtabs" });
  const body = el("div");
  const show = (i) => {
    [...tabs.children].forEach((b, j) => b.classList.toggle("on", i === j));
    body.textContent = "";
    const s = sources[i];
    if (s.text) body.append(richText(s.text));
    if (s.table) body.append(tableEl(s.table));
  };
  sources.forEach((s, i) => tabs.append(el("button", { type: "button", text: s.tab, onclick: () => show(i) })));
  wrap.append(tabs, body);
  show(0);
  return wrap;
}

// ---- question renderers ----

function questionEl(q, onChange) {
  const box = el("div");
  const response = q.kind === "mc" ? { value: null } : { value: [] };
  const changed = () => onChange(isComplete(q, response.value), response.value);

  if (q.passage && q.format === "Critical Reasoning") box.append(richText(q.passage));
  box.append(el("p", { class: "xstem", text: q.stem }));
  if (q.statements) box.append(el("div", { class: "xstatements" }, q.statements.map((s) => el("div", { text: s }))));
  if (q.table) box.append(tableEl(q.table, { sortable: q.format === "Table Analysis" }));
  if (q.chart) box.append(chartEl(q.chart));

  const name = `q-${q.id}`;
  if (q.kind === "mc") {
    box.append(
      el("ul", { class: "xchoices" }, q.choices.map((c, i) =>
        el("li", {}, el("label", {},
          el("input", { type: "radio", name, value: i, onchange: () => { response.value = i; changed(); } }),
          el("span", { text: c })
        ))
      ))
    );
  } else if (q.kind === "yesno") {
    const [a, b] = q.yesno.labels;
    box.append(
      el("table", { class: "xtable" },
        el("thead", {}, el("tr", {}, el("th", { class: "c", text: a }), el("th", { class: "c", text: b }), el("th", { text: "" }))),
        el("tbody", {}, q.yesno.statements.map((s, i) =>
          el("tr", {},
            [0, 1].map((v) => el("td", { class: "c" }, el("input", { type: "radio", name: `${name}-${i}`, "aria-label": `${v ? b : a}: ${s}`, onchange: () => { response.value[i] = v; changed(); } }))),
            el("td", { text: s })
          )
        ))
      )
    );
  } else if (q.kind === "twopart") {
    const [c1, c2] = q.twopart.columns;
    box.append(
      el("table", { class: "xtable" },
        el("thead", {}, el("tr", {}, el("th", { class: "c", text: c1 }), el("th", { class: "c", text: c2 }), el("th", { text: "" }))),
        el("tbody", {}, q.twopart.options.map((opt, i) =>
          el("tr", {},
            [0, 1].map((col) => el("td", { class: "c" }, el("input", { type: "radio", name: `${name}-col${col}`, "aria-label": `${col ? c2 : c1}: ${opt}`, onchange: () => { response.value[col] = i; changed(); } }))),
            el("td", { text: opt })
          )
        ))
      )
    );
  } else if (q.kind === "dropdown") {
    q.dropdown.blanks.forEach((blank, i) => {
      const select = el("select", { "aria-label": blank.before }, el("option", { value: "", text: "Select..." }), blank.options.map((o, j) => el("option", { value: j, text: o })));
      select.addEventListener("change", () => {
        response.value[i] = select.value === "" ? undefined : Number(select.value);
        changed();
      });
      box.append(el("p", { class: "xblank" }, blank.before, " ", select, " ", blank.after || ""));
    });
  }
  return box;
}

function isComplete(q, value) {
  if (q.kind === "mc") return value != null;
  const need = q.kind === "yesno" ? q.yesno.statements.length : q.kind === "twopart" ? 2 : q.dropdown.blanks.length;
  for (let i = 0; i < need; i++) if (value[i] == null) return false;
  return true;
}

// ---- flow ----

function showQuestion() {
  const q = set.questions[index];
  let current = null;
  const next = el("button", { class: "xbtn", disabled: true, text: index === set.questions.length - 1 ? "Submit ›" : "Next ›" });
  const question = questionEl(q, (complete, value) => {
    current = value;
    next.disabled = !complete;
  });

  let body;
  const leftContent = q.sources ? sourcesEl(q.sources) : q.passage && q.format !== "Critical Reasoning" ? richText(q.passage) : null;
  if (leftContent) body = el("div", { class: "xsplit" }, el("div", { class: "xleft" }, leftContent), el("div", { class: "xright" }, question));
  else body = el("div", { class: "xsingle" }, question);

  layout({ section: SECTION_NAMES[q.section], format: q.format, note: gateNote(), body, buttons: [next] });
  $("#count").textContent = `${index + 1} of ${set.questions.length}`;
  shownAt = Date.now();
  clearInterval(clockTimer);
  const tick = () => ($("#clock") ? ($("#clock").textContent = `Time ${clock(Date.now() - shownAt)}`) : null);
  tick();
  clockTimer = setInterval(tick, 1000);

  next.addEventListener("click", async () => {
    next.disabled = true;
    const response = await send({ type: "examAnswer", sessionId: set.sessionId, qid: q.id, response: q.kind === "mc" ? current : [...current], ms: Date.now() - shownAt });
    if (!response.ok) return showMessage("Something went wrong", response.error, [reloadButton("Start over")]);
    index++;
    if (index < set.questions.length) showQuestion();
    else finish();
  });
}

function answerText(q, resp) {
  if (resp == null) return "-";
  if (q.kind === "mc") return q.format === "Data Sufficiency" ? `${"ABCDE"[resp]}: ${q.choices[resp]}` : q.choices[resp];
  if (q.kind === "yesno") return q.yesno.statements.map((s, i) => `${q.yesno.labels[resp[i]] ?? "-"}: ${s}`).join("\n");
  if (q.kind === "twopart") return `${q.twopart.columns[0]}: ${q.twopart.options[resp[0]]}   ${q.twopart.columns[1]}: ${q.twopart.options[resp[1]]}`;
  return q.dropdown.blanks.map((b, i) => b.options[resp[i]] ?? "-").join("  /  ");
}

function reviewCard(item, i) {
  const q = item.question;
  const dots = "●".repeat(q.difficulty) + "○".repeat(5 - q.difficulty);
  const card = el("div", { class: "xcard" },
    el("h3", {},
      el("span", { class: item.correct ? "ok" : "bad", text: item.correct ? "✓ Correct" : "✗ Incorrect" }),
      el("span", { class: "xmeta", text: `${q.format} · ${q.skill} · difficulty ${dots} · ${clock(item.ms)}` })
    ),
    q.passage && q.format !== "Critical Reasoning" ? el("details", { class: "xpass" }, el("summary", { text: "Show passage" }), richText(q.passage)) : null,
    q.passage && q.format === "Critical Reasoning" ? richText(q.passage) : null,
    el("p", { class: "xstem", text: q.stem }),
    q.statements ? el("div", { class: "xstatements" }, q.statements.map((s) => el("div", { text: s }))) : null,
    el("div", { class: "xans" },
      el("b", { text: "Your answer" }), el("span", { style: "white-space: pre-line", text: answerText(q, item.response) }),
      ...(item.correct ? [] : [el("b", { text: "Correct answer" }), el("span", { style: "white-space: pre-line", text: answerText(q, q.answer) })])
    )
  );
  if (item.trap) {
    card.append(el("div", { class: "xtrap" },
      el("strong", { text: `Trap: ${item.trap.name}` }),
      el("div", { text: item.trap.why || item.trap.desc }),
      el("div", { style: "margin-top: 4px" }, el("i", { text: `Beat it: ${item.trap.beat}` }))
    ));
  }
  card.append(el("div", { class: "xexplain", text: q.explain }));
  if (!item.correct) {
    const chips = el("div", { class: "xreasons" }, "Why did you miss it? ");
    for (const [key, label] of REASONS) {
      chips.append(el("button", {
        type: "button",
        text: label,
        onclick: async (e) => {
          [...chips.querySelectorAll("button")].forEach((b) => b.classList.remove("on"));
          e.target.classList.add("on");
          await send({ type: "examReason", attemptId: item.attemptId, reason: key });
        },
      }));
    }
    card.append(chips);
  }
  return card;
}

function reloadButton(label) {
  return el("button", { class: "xbtn", text: label, onclick: () => location.reload() });
}

function searchBox() {
  const input = el("input", { type: "search", name: "q", placeholder: "Search Google or type a URL", autocomplete: "off" });
  const form = el("form", { class: "xsearch", onsubmit: (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    const looksLikeUrl = /^[a-z]+:\/\//i.test(v) || (/^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(v));
    location.href = looksLikeUrl ? (/^[a-z]+:\/\//i.test(v) ? v : `https://${v}`) : `https://www.google.com/search?q=${encodeURIComponent(v)}`;
  } }, input, el("div", { class: "xlinks" },
    el("a", { href: chrome.runtime.getURL("coach.html"), text: "Progress and mistakes" }),
    el("a", { href: chrome.runtime.getURL("exam.html?mode=practice"), text: "Practice a set" })
  ));
  setTimeout(() => input.focus(), 50);
  return form;
}

async function finish() {
  clearInterval(clockTimer);
  const result = await send({ type: "examFinish", sessionId: set.sessionId });
  if (!result.ok) return showMessage("Something went wrong", result.error, [reloadButton("Start over")]);
  const right = result.review.filter((r) => r.correct).length;
  // The iPhone app listens for this to open a covered app after a correct answer.
  window.dispatchEvent(new CustomEvent("gmat:finished", { detail: { mode: MODE, passed: result.passed, right, total: result.review.length, sessionId: set.sessionId } }));
  const body = el("div", { class: "xreview" });
  const buttons = [];

  if (MODE === "newtab") {
    body.append(searchBox());
    body.append(el("p", { class: `xresult ${right ? "pass" : "fail"}`, style: "margin-top: 28px", text: right ? "Correct." : "Not quite. It's saved to your mistake log and will come back." }));
  } else if (MODE === "phone") {
    body.append(el("p", { class: `xresult ${right ? "pass" : "fail"}`, text: right ? "Correct. You're free to go back to your app." : "Not quite. It's saved to your mistake log and will come back." }));
    buttons.push(el("button", { class: "xbtn ghost", text: "Progress", onclick: () => (location.href = chrome.runtime.getURL("coach.html")) }));
    buttons.push(reloadButton("One more ›"));
  } else if (MODE === "gate") {
    const site = result.domain || hostOf(TARGET);
    if (result.passed) {
      body.append(el("p", { class: "xresult pass", text: `${right} of ${result.review.length} right. ${site} is open until ${new Date(result.unlockedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` }));
      buttons.push(el("button", { class: "xbtn", text: `Continue to ${site} ›`, onclick: () => (location.href = TARGET) }));
    } else {
      body.append(el("p", { class: "xresult fail", text: `${right} of ${result.review.length} right. Every question has to be right to open ${site}.` }));
      body.append(el("p", { class: "xdirections", text: "Read the reviews below. You'll get a fresh set, weighted toward what you missed, when the timer runs out." }));
      const retry = el("button", { class: "xbtn", disabled: true, text: "Try again" });
      const tick = () => {
        const left = result.cooldownUntil - Date.now();
        if (left <= 0) {
          retry.disabled = false;
          retry.textContent = "Try new questions ›";
          return;
        }
        retry.textContent = `Try again in ${clock(left)}`;
        setTimeout(tick, 500);
      };
      retry.addEventListener("click", () => location.reload());
      tick();
      buttons.push(retry);
    }
  } else {
    body.append(el("p", { class: "xresult", text: `${right} of ${result.review.length} right.` }));
    buttons.push(el("button", { class: "xbtn ghost", text: "Progress and mistakes", onclick: () => (location.href = chrome.runtime.getURL("coach.html")) }));
    buttons.push(reloadButton("Next set ›"));
  }
  result.review.forEach((item, i) => body.append(reviewCard(item, i)));
  set = null;
  layout({ section: "Review", format: MODE === "gate" ? "Results" : "", note: "", body, buttons });
}

function showMessage(title, text, buttons = [], extra = null) {
  layout({ section: "GMAT practice", format: "", note: "", body: el("div", { class: "xmsg" }, el("h1", { text: title }), el("p", { text }), extra), buttons });
}

async function start() {
  const response = await send({ type: "examStart", mode: MODE, url: TARGET });
  if (!response || !response.ok) return showMessage("Couldn't load questions", response ? response.error : "No response from the extension.", [reloadButton("Try again")]);
  if (response.free) {
    if (TARGET) location.replace(TARGET);
    return;
  }
  if (response.study) return showMessage("Study mode is on", "Only your study sites are open until the session ends. Nothing can be unlocked with questions right now.", [el("button", { class: "xbtn", text: "Open the study page", onclick: () => (location.href = chrome.runtime.getURL(`study.html#${TARGET}`)) })]);
  if (response.blocked) return showMessage(`${response.host} is blocked`, "This site is always blocked. Questions can't open it.", [el("button", { class: "xbtn", text: "Practice instead", onclick: () => (location.href = chrome.runtime.getURL("exam.html?mode=practice")) })]);
  if (response.cooldownUntil) {
    const big = el("div", { class: "xbig", text: "" });
    const retry = el("button", { class: "xbtn", disabled: true, text: "Try new questions ›", onclick: () => location.reload() });
    const tick = () => {
      const left = response.cooldownUntil - Date.now();
      big.textContent = clock(left);
      if (left <= 0) retry.disabled = false;
      else setTimeout(tick, 500);
    };
    showMessage(`Locked for a moment`, `You missed a question for ${response.domain}. A fresh set unlocks when the timer runs out.`, [retry], big);
    tick();
    return;
  }
  set = response;
  index = 0;
  showQuestion();
}

start();
