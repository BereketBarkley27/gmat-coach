// GMAT progress page: stats, Claude's notes, skills, trap catalog, mistake log, site lists.
const $ = (id) => document.getElementById(id);
const send = (message) => chrome.runtime.sendMessage(message);
const SECTION = { quant: "Quant", verbal: "Verbal", di: "Data Insights" };
const REASON = { concept: "Didn't know the concept", trap: "Fell for the trap", misread: "Misread", calculation: "Calculation slip", rushed: "Rushed or guessed" };
let data = null;

const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`);

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function answerText(q, resp) {
  if (!q || resp == null) return "–";
  if (q.kind === "mc") return q.format === "Data Sufficiency" ? "ABCDE"[resp] : q.choices[resp];
  if (q.kind === "yesno") return resp.map((r) => q.yesno.labels[r]).join(", ");
  if (q.kind === "twopart") return `${q.twopart.options[resp[0]]} / ${q.twopart.options[resp[1]]}`;
  return resp.map((r, i) => q.dropdown.blanks[i].options[r]).join(" / ");
}

function renderStats() {
  const box = $("stats");
  box.textContent = "";
  const stat = (big, small) => {
    const d = node("div", "stat");
    d.append(node("b", null, big), node("span", null, small));
    box.append(d);
  };
  const t = data.totals;
  stat(String(t.attempts), "questions answered");
  stat(t.attempts ? pct(t.correct / t.attempts) : "–", "overall accuracy");
  for (const [key, label] of Object.entries(SECTION)) {
    const s = data.bySection[key];
    stat(s ? pct(s.correct / s.attempts) : "–", `${label}${s ? ` (${s.attempts})` : ""}`);
  }
  stat(String(data.reviewsDue), `reviews due (${data.reviewsWaiting} queued)`);
  stat(String(t.bankSize), "questions in the bank");
}

function renderNotes() {
  const box = $("notes");
  box.textContent = "";
  const notes = data.notes;
  if (notes && Array.isArray(notes.notes) && notes.notes.length) {
    if (notes.updatedAt) box.append(node("p", "faint", `Updated ${notes.updatedAt}`));
    for (const n of notes.notes) {
      const p = node("p");
      p.append(node("b", null, n.title ? `${n.title}. ` : ""), document.createTextNode(n.body || ""));
      box.append(p);
    }
  } else {
    box.append(node("p", "muted", 'After some practice, click "Save data for Claude", then ask Claude to "analyze my GMAT mistakes". Claude reads the file, writes notes here on why you\'re missing what you miss, and adds new questions aimed at those spots.'));
  }
}

function renderSkills() {
  const t = $("skills");
  t.textContent = "";
  const head = node("tr");
  ["Type", "Section", "Answered", "Accuracy", "Last 8", "Level"].forEach((h) => head.append(node("th", null, h)));
  t.append(head);
  const order = { "Not started": 5, Beginner: 0, Developing: 1, Solid: 2, Strong: 3, Mastered: 4 };
  const skills = [...data.skills].sort((a, b) => order[a.level] - order[b.level] || (a.accuracy ?? 1) - (b.accuracy ?? 1));
  for (const s of skills) {
    const tr = node("tr");
    tr.append(node("td", null, s.skill), node("td", null, SECTION[s.section] || s.section), node("td", null, String(s.attempts)), node("td", null, pct(s.accuracy)));
    const dots = node("td", "dots");
    s.last8.forEach((ok) => dots.append(node("span", ok ? "y" : "n")));
    tr.append(dots);
    const lvl = node("td");
    const cls = s.level === "Mastered" || s.level === "Strong" ? "good" : s.level === "Solid" ? "mid" : s.level === "Not started" ? "" : "bad";
    lvl.append(node("span", `pill ${cls}`, s.level));
    tr.append(lvl);
    t.append(tr);
  }
}

function renderTraps() {
  const box = $("traps");
  box.textContent = "";
  const fTrap = $("fTrap");
  fTrap.length = 1;
  for (const [key, label] of Object.entries(SECTION)) {
    const group = node("div", "trapgroup");
    group.append(node("h3", null, label));
    const rank = { "Falling for it": 0, Improving: 1, "Not seen yet": 2, Beaten: 3 };
    for (const t of data.traps.filter((x) => x.section === key).sort((a, b) => rank[a.status] - rank[b.status])) {
      const row = node("div", "trap");
      row.append(node("b", null, t.name));
      const cls = t.status === "Beaten" ? "good" : t.status === "Improving" ? "mid" : t.status === "Falling for it" ? "bad" : "";
      const right = node("div");
      right.append(node("span", `pill ${cls}`, t.status));
      right.append(node("div", "faint", t.faced ? `fell ${t.fell} of ${t.faced}` : ""));
      row.append(right);
      row.append(node("div", "desc", `${t.desc} Beat it: ${t.beat}`));
      group.append(row);
      const opt = node("option", null, t.name);
      opt.value = t.id;
      fTrap.append(opt);
    }
    box.append(group);
  }
}

function renderMistakes() {
  const box = $("mistakes");
  box.textContent = "";
  const section = $("fSection").value;
  const trap = $("fTrap").value;
  const traps = Object.fromEntries(data.traps.map((t) => [t.id, t]));
  const list = data.mistakes.filter((m) => (!section || m.section === section) && (!trap || m.trap === trap));
  if (!list.length) {
    box.append(node("p", "faint", data.mistakes.length ? "No mistakes match these filters." : "No mistakes yet."));
    return;
  }
  for (const m of list.slice(0, 100)) {
    const q = m.question;
    const item = node("div", "mistake");
    const top = node("div", "top");
    top.append(node("span", null, `${new Date(m.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${m.format} · ${m.skill} · difficulty ${m.difficulty}`));
    top.append(node("span", null, m.reason ? REASON[m.reason] : ""));
    item.append(top);
    item.append(node("div", "stem", q ? q.stem : `(question ${m.qid} is no longer in the bank)`));
    const row = node("div", "row2");
    row.append(node("span", null, "You: "), document.createTextNode(answerText(q, m.response)), node("span", null, "   Correct: "), document.createTextNode(q ? answerText(q, q.answer) : "–"));
    item.append(row);
    if (m.trap && traps[m.trap]) {
      const tp = node("div", "row2");
      tp.append(node("span", null, "Trap: "), document.createTextNode(`${traps[m.trap].name}. ${(q && q.why && q.why[m.whyKey]) || traps[m.trap].desc}`));
      item.append(tp);
    }
    if (q) {
      const d = node("details", "faint");
      d.append(node("summary", null, "Explanation"), node("p", null, q.explain));
      item.append(d);
    }
    box.append(item);
  }
}

async function loadLists() {
  const lists = await send({ type: "gateLists" });
  $("funList").value = (lists.pendingFun || lists.fun).join("\n");
  $("schoolList").value = (lists.pendingSchool || lists.school).join("\n");
  const notes = [];
  if (lists.pendingFun) {
    const leaving = lists.fun.filter((d) => !lists.pendingFun.includes(d));
    if (leaving.length) notes.push(`Still fun today, normal from tomorrow: ${leaving.join(", ")}.`);
  }
  if (lists.pendingSchool) {
    const adding = lists.pendingSchool.filter((d) => !lists.school.includes(d));
    if (adding.length) notes.push(`Question-free from tomorrow: ${adding.join(", ")}.`);
  }
  $("listsPending").hidden = !notes.length;
  $("listsPending").textContent = notes.join(" ");
}

async function load() {
  data = await send({ type: "coachData" });
  if (!data.ok) {
    $("stats").textContent = data.error;
    return;
  }
  renderStats();
  renderNotes();
  renderSkills();
  renderTraps();
  renderMistakes();
}

$("fSection").addEventListener("change", renderMistakes);
$("fTrap").addEventListener("change", renderMistakes);

$("exportBtn").addEventListener("click", async () => {
  const r = await send({ type: "coachExport" });
  $("exportMsg").textContent = r.ok ? `Saved to ${r.path}. Now ask Claude to "analyze my GMAT mistakes".` : r.error;
});

$("saveLists").addEventListener("click", async () => {
  $("listsError").textContent = "";
  const r = await send({ type: "gateSaveLists", fun: $("funList").value.split(/\s+/), school: $("schoolList").value.split(/\s+/) });
  if (!r.ok) {
    $("listsError").textContent = r.error;
    return;
  }
  $("listsMsg").textContent = r.deferred.length ? "Saved. Loosening changes apply tomorrow." : "Saved.";
  setTimeout(() => ($("listsMsg").textContent = ""), 4000);
  loadLists();
});

load();
loadLists();
