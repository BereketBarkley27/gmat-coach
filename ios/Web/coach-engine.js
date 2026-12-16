// GMAT question coach, loaded by background.js after gmat-mode.js.
//
// - Question packs live in questions/ (index.json lists them). Unpacked extensions read files
//   from disk on every fetch, so Claude can add packs without a reload.
// - Every answer is stored as an attempt with the trap that caught you, so the progress page
//   can show weak skills and traps, and "Save data for Claude" can hand the history over.
// - Missed questions come back on a spaced schedule, and the next questions lean toward the
//   same skill and trap.
// - Sites are gated by tier: school sites are free, other sites ask 1 medium question an hour,
//   fun sites ask 3 hard questions and every one must be right. Always-blocked sites stay
//   blocked: their block rules beat the gate redirect.

const GATE_FUN_RULE_ID = 110;
const GATE_OTHER_RULE_ID = 111;
const GATE_EXPIRE_ALARM = "gate-expire";
const FUN_UNLOCK_MINUTES = 20;
const OTHER_UNLOCK_MINUTES = 60;
const GATE_COOLDOWN_MINUTES = 2;
const REVIEW_STEPS_DAYS = [3, 7, 21];
const FIRST_REVIEW_MINUTES = 24 * 60; // a miss comes back the next day, not while the answer is still fresh
const MAX_ATTEMPTS = 5000;

const DEFAULT_FUN_SITES = [
  "netflix.com", "hulu.com", "disneyplus.com", "max.com", "primevideo.com", "peacocktv.com", "paramountplus.com",
  "crunchyroll.com", "twitch.tv", "kick.com", "espn.com", "bleacherreport.com", "nba.com", "nfl.com", "mlb.com",
  "theathletic.com", "9gag.com", "imgur.com", "tumblr.com", "pinterest.com", "buzzfeed.com", "facebook.com",
  "snapchat.com", "discord.com", "roblox.com", "steampowered.com", "store.steampowered.com", "epicgames.com",
  "poki.com", "crazygames.com", "chess.com", "lichess.org", "tmz.com", "vimeo.com", "dailymotion.com",
  "fanduel.com", "draftkings.com", "amazon.com", "ebay.com", "etsy.com",
];

const DEFAULT_SCHOOL_SITES = [
  "edu", "instructure.com", "blackboard.com", "brightspace.com", "d2l.com", "moodle.org", "canvas.net",
  "coursera.org", "edx.org", "quizlet.com", "chegg.com", "wikipedia.org", "scholar.google.com", "jstor.org",
  "overleaf.com", "notion.so", "notion.site", "office.com", "microsoft365.com", "wolframalpha.com",
  "desmos.com", "github.com", "stackoverflow.com", "claude.ai", "anthropic.com", "chatgpt.com",
  "mail.google.com", "calendar.google.com", "classroom.google.com",
];

// Never asked about: search engines (they carry their own SafeSearch rules), local dev servers,
// and LinkedIn (it has its own daily visit limit).
// background.js may hold YouTube in a separate, time-limited list. If it doesn't, YouTube is
// just part of BLOCKED_DOMAINS and these return nothing extra.
const youtubeDomains = () => (typeof YOUTUBE_DOMAINS === "undefined" ? [] : YOUTUBE_DOMAINS);
const youtubeOpenUntil = () => (typeof YOUTUBE_UNBLOCKED_UNTIL === "undefined" ? 0 : YOUTUBE_UNBLOCKED_UNTIL);

const ALWAYS_FREE = ["localhost", "127.0.0.1", "bing.com", "duckduckgo.com", "linkedin.com", "chromewebstore.google.com"];

const TIERS = {
  fun: { count: 3, minD: 4, maxD: 5, minutes: FUN_UNLOCK_MINUTES },
  other: { count: 1, minD: 2, maxD: 4, minutes: OTHER_UNLOCK_MINUTES },
};

let coachQueue = Promise.resolve();
function withCoach(fn) {
  const run = coachQueue.then(fn);
  coachQueue = run.catch(() => {});
  return run;
}

// ---- question packs ------------------------------------------------------------------------

async function fetchJson(path) {
  const res = await fetch(chrome.runtime.getURL(path), { cache: "no-store" });
  if (!res.ok) throw new Error(`Can't read ${path}`);
  return res.json();
}

async function loadBank() {
  const index = await fetchJson("questions/index.json");
  const byId = {};
  for (const pack of index.packs || []) {
    try {
      const data = await fetchJson(`questions/${pack}`);
      for (const q of data.questions || []) {
        if (q && q.id && !byId[q.id]) byId[q.id] = { ...q, pack };
      }
    } catch {
      // A broken pack shouldn't stop the others.
    }
  }
  return byId;
}

async function loadTraps() {
  return fetchJson("questions/traps.json");
}

async function loadCoachNotes() {
  try {
    return await fetchJson("questions/coach-notes.json");
  } catch {
    return null;
  }
}

// What the question page may see before answering.
function publicQuestion(q) {
  const { answer, explain, traps, trap, why, ...rest } = q;
  return rest;
}

// ---- stored state --------------------------------------------------------------------------

async function loadCoach() {
  const { coach } = await chrome.storage.local.get("coach");
  return { attempts: [], ratings: {}, reviews: {}, similar: [], shown: {}, ...(coach || {}) };
}

async function saveCoach(c) {
  if (c.attempts.length > MAX_ATTEMPTS) c.attempts = c.attempts.slice(-MAX_ATTEMPTS);
  await chrome.storage.local.set({ coach: c });
}

function freshGate() {
  return {
    unlocks: {},
    cooldowns: {},
    fun: [...DEFAULT_FUN_SITES],
    school: [...DEFAULT_SCHOOL_SITES],
    pendingFun: null,
    pendingSchool: null,
    pendingFrom: 0,
  };
}

async function loadGate() {
  const { gate } = await chrome.storage.local.get("gate");
  const g = { ...freshGate(), ...(gate || {}) };
  const now = Date.now();
  if (g.pendingFrom && now >= g.pendingFrom) {
    if (g.pendingFun) g.fun = g.pendingFun;
    if (g.pendingSchool) g.school = g.pendingSchool;
    g.pendingFun = g.pendingSchool = null;
    g.pendingFrom = 0;
  }
  for (const map of [g.unlocks, g.cooldowns]) for (const d of Object.keys(map)) if (map[d] <= now) delete map[d];
  return g;
}

async function saveGate(g) {
  await chrome.storage.local.set({ gate: g });
}

// Until midnight, a site removed from the fun list is still fun, and a site added to the
// school list isn't free yet: loosening waits, tightening is immediate.
function effectiveFun(g) {
  return g.pendingFun ? [...new Set([...g.fun, ...g.pendingFun])] : g.fun;
}
function effectiveSchool(g) {
  return g.pendingSchool ? g.school.filter((d) => g.pendingSchool.includes(d)) : g.school;
}

// ---- site tiers ----------------------------------------------------------------------------

function domainMatch(host, list) {
  host = host.toLowerCase();
  return list.find((d) => host === d || host.endsWith("." + d)) || null;
}

const TWO_PART_SUFFIX = /^(co|com|org|net|ac|gov|edu)$/;
function baseDomain(host) {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const n = parts.length;
  if (parts[n - 1].length === 2 && TWO_PART_SUFFIX.test(parts[n - 2])) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

async function siteTier(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return { tier: "none" };
  }
  const g = await loadGate();
  const study = await loadGmat();
  const blockedList = [...BLOCKED_DOMAINS, ...(Date.now() >= youtubeOpenUntil() ? youtubeDomains() : [])];
  if (domainMatch(host, blockedList)) return { tier: "blocked", host };
  if (domainMatch(host, [...ALWAYS_FREE, ...effectiveSchool(g), ...effectiveAllowlist(study)])) return { tier: "school", host };
  const fun = domainMatch(host, effectiveFun(g));
  if (fun) return { tier: "fun", host, domain: fun };
  return { tier: "other", host, domain: baseDomain(host) };
}

function examPageBase() {
  return chrome.runtime.getURL("exam.html");
}

async function syncGate() {
  const now = Date.now();
  const { pausedUntil = 0 } = await chrome.storage.local.get("pausedUntil");
  const removeRuleIds = [GATE_FUN_RULE_ID, GATE_OTHER_RULE_ID];
  if (pausedUntil > now) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    return;
  }
  const g = await loadGate();
  await saveGate(g);
  const study = await loadGmat();
  const unlocked = Object.keys(g.unlocks);
  const fun = effectiveFun(g);
  const free = [...new Set([...ALWAYS_FREE, ...effectiveSchool(g), ...effectiveAllowlist(study)])];
  const blocked = [...BLOCKED_DOMAINS, ...youtubeDomains()];
  const redirect = { type: "redirect", redirect: { regexSubstitution: `${examPageBase()}?mode=gate#\\0` } };
  // Priority 1: the always-blocked rules (also priority 1) win over a redirect at the same
  // priority, so a blocked site can never be opened by answering questions.
  const funExcluded = [...new Set([...unlocked, ...free])].filter(Boolean);
  const addRules = [
    {
      id: GATE_FUN_RULE_ID,
      priority: 1,
      action: redirect,
      condition: {
        regexFilter: "^https?://.*",
        requestDomains: fun,
        ...(funExcluded.length ? { excludedRequestDomains: funExcluded } : {}),
        resourceTypes: ["main_frame"],
      },
    },
    {
      id: GATE_OTHER_RULE_ID,
      priority: 1,
      action: redirect,
      condition: {
        regexFilter: "^https?://.*",
        excludedRequestDomains: [...new Set([...free, ...fun, ...unlocked, ...blocked])],
        resourceTypes: ["main_frame"],
      },
    },
  ];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });

  const expiries = Object.values(g.unlocks);
  if (expiries.length) chrome.alarms.create(GATE_EXPIRE_ALARM, { when: Math.min(...expiries) + 500 });
}

// When a fun-site unlock runs out, tabs still on it go back to the questions.
async function relockExpiredFunTabs() {
  const g = await loadGate();
  const fun = effectiveFun(g);
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  for (const tab of tabs) {
    let host;
    try {
      host = new URL(tab.url).hostname;
    } catch {
      continue;
    }
    const match = domainMatch(host, fun);
    if (match && !g.unlocks[match] && !domainMatch(host, effectiveSchool(g))) {
      chrome.tabs.update(tab.id, { url: `${examPageBase()}?mode=gate#${tab.url}` }).catch(() => {});
    }
  }
}

// ---- picking questions ---------------------------------------------------------------------

function rating(c, skill) {
  return c.ratings[skill] ?? 2.5;
}

function lastSeen(c) {
  // A question counts as seen when it was answered or just shown (a gate closed without answering).
  const seen = { ...(c.shown || {}) };
  for (const a of c.attempts) seen[a.qid] = Math.max(seen[a.qid] || 0, a.at);
  return seen;
}

// Reading passages and multi-source tabs are shared by several questions; those count as one group.
function groupKey(q) {
  if (q.sources) return JSON.stringify(q.sources);
  if (q.passage && q.format !== "Critical Reasoning") return q.passage;
  return null;
}

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;

// How strongly a question you've already seen is held back, by how long ago you saw it.
function seenPenalty(ago) {
  if (ago < 10 * MINUTE) return 14;
  if (ago < DAY) return 9;
  if (ago < 7 * DAY) return 6;
  if (ago < 30 * DAY) return 4;
  return 2.5;
}

function pickQuestions(bank, c, now, { count, load, minD = 1, maxD = 5, adaptive = false, rand = Math.random }) {
  const seen = lastSeen(c);
  const picked = [];
  const similar = [...c.similar];
  let total = 0;
  const weight = (d) => (d >= 4 ? 3 : d === 3 ? 1.5 : 1);
  const all = Object.values(bank);

  // What you've done lately, newest last, so the next pick moves on to something else.
  const recent = c.attempts.slice(-8).map((a) => bank[a.qid]).filter(Boolean);
  const recentGroups = new Set(c.attempts.slice(-12).map((a) => bank[a.qid] && groupKey(bank[a.qid])).filter(Boolean));
  // At most one review of an old miss in every 4 questions, so reviews don't crowd out new ones.
  const shownSinceReview = c.reviewShownAt ? Object.values(c.shown || {}).filter((t) => t > c.reviewShownAt).length : Infinity;
  let reviewTurn = shownSinceReview >= 3;

  while (picked.length < (count || 3) && (!load || total < load)) {
    let pool = all.filter((q) => q.difficulty >= minD && q.difficulty <= maxD && !picked.includes(q));
    if (!pool.length) pool = all.filter((q) => !picked.includes(q));
    if (!pool.length) break;
    const history = [...recent, ...picked];
    const lastTwoFormats = history.slice(-2).map((q) => q.format);
    let best = null;
    let bestScore = -Infinity;
    let bestSimilar = -1;
    for (const q of pool) {
      const r = rating(c, q.skill);
      let score = rand() * 1.5;
      const review = c.reviews[q.id];
      const due = reviewTurn && review && review.due <= now;
      const ago = seen[q.id] == null ? Infinity : now - seen[q.id];
      if (due) score += 5;
      else if (ago < Infinity) score -= seenPenalty(ago);
      else score += 0.8;

      // After a miss, bring a new question on the same skill, not one you've done in the last week.
      const qTraps = new Set([...Object.values(q.traps || {}), q.trap].filter(Boolean));
      const simIndex = ago > 7 * DAY ? similar.findIndex((s) => s.skill === q.skill && s.from !== q.id) : -1;
      if (simIndex >= 0) {
        score += 3;
        if (qTraps.has(similar[simIndex].trap)) score += 1;
      }
      score += (5 - r) * 0.6;
      if (adaptive) score -= Math.abs(q.difficulty - (r + 0.5)) * 0.7;

      // Mix it up: hold back skills, formats and passages you've just had. A review that's due keeps its turn.
      const g = groupKey(q);
      if (!due) {
        score -= history.filter((h) => h.skill === q.skill).length * 1.2;
        if (picked.some((h) => h.skill === q.skill)) score -= 3;
        score -= lastTwoFormats.filter((f) => f === q.format).length * 0.6;
        if (g && recentGroups.has(g)) score -= 4;
      }
      if (g && picked.some((h) => groupKey(h) === g)) score -= 4;

      if (score > bestScore) {
        bestScore = score;
        best = q;
        bestSimilar = simIndex;
      }
    }
    picked.push(best);
    total += weight(best.difficulty);
    if (c.reviews[best.id] && c.reviews[best.id].due <= now) reviewTurn = false;
    if (bestSimilar >= 0) similar.splice(bestSimilar, 1);
  }
  return { picked, similar };
}

// Remember what was shown, so a gate you close without answering doesn't show the same question again.
function markShown(c, questions, now) {
  const shown = { ...(c.shown || {}) };
  for (const q of questions) {
    shown[q.id] = now;
    if (c.reviews[q.id] && c.reviews[q.id].due <= now) c.reviewShownAt = now;
  }
  const keep = Object.entries(shown).sort((a, b) => b[1] - a[1]).slice(0, 400);
  c.shown = Object.fromEntries(keep);
}

// ---- grading -------------------------------------------------------------------------------

function grade(q, response) {
  if (q.kind === "mc") {
    const correct = Number(response) === q.answer;
    return { correct, trap: correct ? null : (q.traps || {})[String(response)] || q.trap || null, whyKey: String(response) };
  }
  const resp = Array.isArray(response) ? response.map(Number) : [];
  let trap = null;
  let whyKey = null;
  let correct = resp.length === q.answer.length;
  q.answer.forEach((a, i) => {
    if (resp[i] !== a) {
      correct = false;
      if (!trap) {
        whyKey = `p${i}:${resp[i]}`;
        trap = (q.traps || {})[whyKey] || q.trap || null;
      }
    }
  });
  return { correct, trap, whyKey };
}

function recordAttempt(c, q, response, ms, meta, now) {
  const { correct, trap, whyKey } = grade(q, response);
  const attempt = {
    id: `a${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    qid: q.id,
    at: now,
    ms: Math.max(0, Math.round(ms || 0)),
    response,
    correct,
    skill: q.skill,
    section: q.section,
    format: q.format,
    difficulty: q.difficulty,
    trap,
    whyKey,
    trapsFaced: [...new Set([...Object.values(q.traps || {}), q.trap].filter(Boolean))],
    mode: meta.mode,
    site: meta.domain || null,
    reason: null,
  };
  c.attempts.push(attempt);

  // Skill rating moves toward the difficulty you can handle (simple Elo on a 1-5 scale).
  const r = rating(c, q.skill);
  const expected = 1 / (1 + Math.exp(q.difficulty - r));
  c.ratings[q.skill] = Math.min(5, Math.max(1, r + 0.5 * ((correct ? 1 : 0) - expected)));

  // Spaced review of misses: back in 1 day, then 3, 7 and 21 days; cleared after that.
  const review = c.reviews[q.id];
  if (!correct) {
    c.reviews[q.id] = { due: now + FIRST_REVIEW_MINUTES * 60000, step: -1, misses: (review?.misses || 0) + 1 };
    c.similar = [...c.similar, { skill: q.skill, trap, from: q.id }].slice(-10);
  } else if (review) {
    const step = review.step + 1;
    if (step >= REVIEW_STEPS_DAYS.length) delete c.reviews[q.id];
    else c.reviews[q.id] = { ...review, step, due: now + REVIEW_STEPS_DAYS[step] * 86400000 };
  }
  return attempt;
}

// ---- exam sessions -------------------------------------------------------------------------

async function getSessions() {
  const { examSessions = {} } = await chrome.storage.session.get("examSessions");
  return examSessions;
}

async function putSession(s) {
  const sessions = await getSessions();
  const now = Date.now();
  for (const [id, old] of Object.entries(sessions)) if (now - old.created > 6 * 3600000) delete sessions[id];
  sessions[s.id] = s;
  await chrome.storage.session.set({ examSessions: sessions });
}

async function examStart(message) {
  const mode = ["gate", "newtab", "practice", "phone"].includes(message.mode) ? message.mode : "practice";
  const now = Date.now();
  let site = null;
  if (mode === "gate") {
    site = await siteTier(String(message.url || ""));
    const st = studyState(await loadGmat(), now, false);
    const { pausedUntil = 0 } = await chrome.storage.local.get("pausedUntil");
    if (st.running && pausedUntil <= now) return { ok: true, study: true };
    if (site.tier === "blocked") return { ok: true, blocked: true, host: site.host };
    if (site.tier === "school" || site.tier === "none") return { ok: true, free: true };
    const g = await loadGate();
    if (g.unlocks[site.domain]) return { ok: true, free: true };
    if (g.cooldowns[site.domain]) return { ok: true, cooldownUntil: g.cooldowns[site.domain], domain: site.domain, tier: site.tier };
  }

  return withCoach(async () => {
    const bank = await loadBank();
    const c = await loadCoach();
    const opts =
      mode === "gate" ? { count: TIERS[site.tier].count, minD: TIERS[site.tier].minD, maxD: TIERS[site.tier].maxD }
      : mode === "newtab" || mode === "phone" ? { count: 1, adaptive: true }
      : { count: 3, load: 3, adaptive: true };
    const { picked, similar } = pickQuestions(bank, c, now, opts);
    if (!picked.length) return { ok: false, error: "No questions found. Check the questions folder." };
    c.similar = similar;
    markShown(c, picked, now);
    await saveCoach(c);
    const session = {
      id: `s${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      mode,
      tier: site?.tier || null,
      domain: site?.domain || null,
      url: message.url || null,
      qids: picked.map((q) => q.id),
      attempts: {},
      created: now,
      done: false,
    };
    await putSession(session);
    return {
      ok: true,
      sessionId: session.id,
      mode,
      tier: session.tier,
      domain: session.domain,
      unlockMinutes: site ? TIERS[site.tier].minutes : null,
      questions: picked.map(publicQuestion),
    };
  });
}

async function examAnswer(message) {
  return withCoach(async () => {
    const sessions = await getSessions();
    const s = sessions[message.sessionId];
    if (!s || s.done) throw new Error("This question set has ended. Reload to get new questions.");
    if (!s.qids.includes(message.qid)) throw new Error("That question isn't part of this set.");
    if (s.attempts[message.qid]) return { ok: true };
    const bank = await loadBank();
    const q = bank[message.qid];
    if (!q) throw new Error("Question not found.");
    const c = await loadCoach();
    const attempt = recordAttempt(c, q, message.response, message.ms, s, Date.now());
    await saveCoach(c);
    s.attempts[message.qid] = attempt.id;
    await putSession(s);
    return { ok: true };
  });
}

async function examFinish(message) {
  const result = await withCoach(async () => {
    const sessions = await getSessions();
    const s = sessions[message.sessionId];
    if (!s) throw new Error("This question set has ended.");
    if (s.qids.some((id) => !s.attempts[id])) throw new Error("Answer every question first.");
    const [bank, traps, c] = await Promise.all([loadBank(), loadTraps(), loadCoach()]);
    const byId = Object.fromEntries(c.attempts.map((a) => [a.id, a]));
    const review = s.qids.map((qid) => {
      const q = bank[qid];
      const a = byId[s.attempts[qid]];
      return {
        question: q,
        attemptId: a.id,
        response: a.response,
        correct: a.correct,
        ms: a.ms,
        trap: a.trap ? { id: a.trap, ...traps[a.trap], why: (q.why || {})[a.whyKey] || null } : null,
      };
    });
    const passed = review.every((r) => r.correct);
    const firstFinish = !s.done;
    s.done = true;
    await putSession(s);
    return { s, review, passed, firstFinish };
  });

  const { s, review, passed, firstFinish } = result;
  const out = { ok: true, mode: s.mode, review, passed, url: s.url, domain: s.domain, tier: s.tier };
  if (s.mode === "gate") {
    const g = await loadGate();
    const now = Date.now();
    if (passed) {
      if (firstFinish || !g.unlocks[s.domain]) g.unlocks[s.domain] = now + TIERS[s.tier].minutes * 60000;
      delete g.cooldowns[s.domain];
      out.unlockedUntil = g.unlocks[s.domain];
    } else {
      if (firstFinish) g.cooldowns[s.domain] = now + GATE_COOLDOWN_MINUTES * 60000;
      out.cooldownUntil = g.cooldowns[s.domain] || now;
    }
    await saveGate(g);
    await syncGate();
  }
  return out;
}

async function examReason(message) {
  const reasons = ["concept", "trap", "misread", "calculation", "rushed"];
  if (!reasons.includes(message.reason)) throw new Error("Unknown reason.");
  return withCoach(async () => {
    const c = await loadCoach();
    const a = c.attempts.find((x) => x.id === message.attemptId);
    if (!a) throw new Error("Attempt not found.");
    a.reason = message.reason;
    await saveCoach(c);
    return { ok: true };
  });
}

// ---- progress and export -------------------------------------------------------------------

const LEVELS = ["Beginner", "Developing", "Solid", "Strong", "Mastered"];

function skillSummary(c, bank) {
  const skills = {};
  for (const q of Object.values(bank)) skills[q.skill] ??= { skill: q.skill, section: q.section, format: q.format, attempts: 0, correct: 0, recent: [] };
  for (const a of c.attempts) {
    const s = (skills[a.skill] ??= { skill: a.skill, section: a.section, format: a.format, attempts: 0, correct: 0, recent: [] });
    s.attempts++;
    if (a.correct) s.correct++;
    s.recent.push(a.correct);
  }
  return Object.values(skills).map((s) => {
    const r = rating(c, s.skill);
    const last8 = s.recent.slice(-8);
    const recentAcc = last8.length ? last8.filter(Boolean).length / last8.length : null;
    const mastered = last8.length >= 8 && recentAcc >= 0.9 && r >= 4;
    return {
      skill: s.skill,
      section: s.section,
      format: s.format,
      attempts: s.attempts,
      accuracy: s.attempts ? s.correct / s.attempts : null,
      recentAccuracy: recentAcc,
      rating: Math.round(r * 10) / 10,
      level: !s.attempts ? "Not started" : mastered ? "Mastered" : LEVELS[Math.min(3, Math.floor(r - 1))],
      last8,
    };
  });
}

function trapSummary(c, traps) {
  return Object.entries(traps).map(([id, t]) => {
    const faced = c.attempts.filter((a) => a.trapsFaced.includes(id));
    const fell = faced.filter((a) => a.trap === id);
    const last3 = faced.slice(-3);
    let status = "Not seen yet";
    if (faced.length) {
      if (faced.length >= 3 && last3.every((a) => a.trap !== id)) status = "Beaten";
      else if (fell.length && last3.some((a) => a.trap === id)) status = "Falling for it";
      else status = "Improving";
    }
    return { id, ...t, faced: faced.length, fell: fell.length, status };
  });
}

async function coachData() {
  const [bank, traps, c, notes] = await Promise.all([loadBank(), loadTraps(), loadCoach(), loadCoachNotes()]);
  const now = Date.now();
  const wrong = c.attempts.filter((a) => !a.correct).slice(-300).reverse().map((a) => ({ ...a, question: bank[a.qid] || null }));
  const bySection = {};
  for (const a of c.attempts) {
    const s = (bySection[a.section] ??= { attempts: 0, correct: 0 });
    s.attempts++;
    if (a.correct) s.correct++;
  }
  return {
    ok: true,
    totals: { attempts: c.attempts.length, correct: c.attempts.filter((a) => a.correct).length, bankSize: Object.keys(bank).length },
    bySection,
    reviewsDue: Object.values(c.reviews).filter((r) => r.due <= now).length,
    reviewsWaiting: Object.keys(c.reviews).length,
    skills: skillSummary(c, bank),
    traps: trapSummary(c, traps),
    mistakes: wrong,
    notes,
  };
}

async function coachExport() {
  const [bank, traps, c] = await Promise.all([loadBank(), loadTraps(), loadCoach()]);
  const data = {
    exportedAt: new Date().toISOString(),
    note: "GMAT coach data from Locked Blocker. Question text lives in locked-blocker/questions/*.json, keyed by qid.",
    totals: { attempts: c.attempts.length, correct: c.attempts.filter((a) => a.correct).length },
    skills: skillSummary(c, bank),
    traps: trapSummary(c, traps).map(({ id, name, faced, fell, status }) => ({ id, name, faced, fell, status })),
    reviews: c.reviews,
    attempts: c.attempts,
  };
  const url = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data, null, 1))}`;
  const downloadId = await chrome.downloads.download({ url, filename: "gmat-coach/gmat-data.json", conflictAction: "overwrite", saveAs: false });
  return { ok: true, downloadId, path: "Downloads/gmat-coach/gmat-data.json" };
}

// ---- site lists ----------------------------------------------------------------------------

async function gateLists() {
  const g = await loadGate();
  return { ok: true, fun: g.fun, school: g.school, pendingFun: g.pendingFun, pendingSchool: g.pendingSchool, pendingFrom: g.pendingFrom, alwaysFree: ALWAYS_FREE };
}

async function gateSaveLists(message) {
  const g = await loadGate();
  const now = Date.now();
  const deferred = [];
  if (message.fun) {
    const next = cleanDomains(message.fun);
    if (g.fun.every((d) => next.includes(d))) {
      g.fun = next; // only additions: stricter, applies now
      g.pendingFun = null;
    } else {
      g.pendingFun = next;
      deferred.push("fun");
    }
  }
  if (message.school) {
    const next = cleanDomainsAllowTld(message.school);
    if (next.every((d) => g.school.includes(d))) {
      g.school = next; // only removals: stricter, applies now
      g.pendingSchool = null;
    } else {
      g.pendingSchool = next;
      deferred.push("school");
    }
  }
  g.pendingFrom = g.pendingFun || g.pendingSchool ? nextMidnight(now) : 0;
  await saveGate(g);
  await syncGate();
  return { ok: true, deferred };
}

function cleanDomainsAllowTld(list) {
  const tlds = list.map((d) => String(d).trim().toLowerCase()).filter((d) => /^[a-z]{2,6}$/.test(d));
  return [...tlds, ...cleanDomains(list.filter((d) => !/^[a-z]{2,6}$/.test(String(d).trim().toLowerCase())))];
}

// ---- messages ------------------------------------------------------------------------------

async function handleCoachMessage(message) {
  try {
    switch (message.type) {
      case "examStart":
        return await examStart(message);
      case "examAnswer":
        return await examAnswer(message);
      case "examFinish":
        return await examFinish(message);
      case "examReason":
        return await examReason(message);
      case "coachData":
        return await coachData();
      case "coachExport":
        return await coachExport();
      case "gateLists":
        return await gateLists();
      case "gateSaveLists":
        return await gateSaveLists(message);
      default:
        return { ok: false, error: "Unknown request." };
    }
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
