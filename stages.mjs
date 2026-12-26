// Every stage of an event (submission, shortlist, final, results…) from the sites' own pages.
// Used by fetch.mjs. A stage is { n: name, k: kind, s: start, e: end }; s and e are either a full
// time (ISO) or just a day ('2027-01-05') when that is all the organiser wrote. No AI, no keys.

import { rulesOf } from './rules.mjs';

const UA = { 'user-agent': 'Mozilla/5.0 (personal hackathon tracker)' };

// ---------- What kind of stage it is ----------
export function stageKind(name = '') {
  const t = String(name).toLowerCase();
  if (/problem statements?|themes? (reveal|release)/.test(t)) return 'problem';
  if (/shortlist|finalists?\b|selected teams|teams selected|qualified teams/.test(t)) return 'shortlist';
  if (/result|winner|prize distribution|felicitation|award/.test(t)) return 'result';
  if (/submi|\bppts?\b|\bproposal|abstract|pitch deck|screening|\bidea (round|phase)/.test(t)) return 'submit';
  if (/regist|\bappl(y|ications?)\b|team formation/.test(t)) return 'reg';
  if (/fina(l|le)\b|hackathon|offline|on-?campus|\bevent\b|\bhack\b|prototyping|development|\bround\b|showcase|demo day|\bpitch|workshop|session|qualifier|contest/.test(t)) return 'event';
  return 'other';
}

// ---------- Dates as people write them ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const D = '(\\d{1,2})(?:st|nd|rd|th)?';
const Y = "(?:,?\\s*'?(20\\d\\d))?";
const DASH = '\\s*(?:-|–|—|to|and|&)\\s*';
const FORMS = [
  // 7 November 2026 - 15 December 2026
  [`\\b${D}\\s+(?:of\\s+)?${MON}${Y}${DASH}${D}\\s+(?:of\\s+)?${MON}${Y}`, (m) => [[m[1], m[2], m[3]], [m[4], m[5], m[6]]]],
  // November 7, 2026 - December 15, 2026
  [`\\b${MON}\\s+${D}${Y}${DASH}${MON}\\s+${D}${Y}`, (m) => [[m[2], m[1], m[3]], [m[5], m[4], m[6]]]],
  // 29-30 January 2027
  [`\\b${D}${DASH}${D}\\s+(?:of\\s+)?${MON}${Y}`, (m) => [[m[1], m[3], m[4]], [m[2], m[3], m[4]]]],
  // January 9 - 10, 2027
  [`\\b${MON}\\s+${D}${DASH}${D}${Y}\\b`, (m) => [[m[2], m[1], m[4]], [m[3], m[1], m[4]]]],
  // 5 January 2027
  [`\\b${D}[\\s-]+(?:of\\s+)?${MON}${Y}`, (m) => [[m[1], m[2], m[3]]]],
  // January 5, 2027
  [`\\b${MON}\\s+${D}${Y}\\b`, (m) => [[m[2], m[1], m[3]]]],
].map(([re, get]) => [new RegExp(re, 'i'), get]);

function day([d, mon, y], now, year) {
  const m = MONTHS.indexOf(mon.toLowerCase().slice(0, 3));
  let yy = Number(y || year) || 0;
  if (!yy) {
    yy = new Date(now).getUTCFullYear();
    if (Date.UTC(yy, m, d) < now - 180 * 86400000) yy += 1; // no year written: the nearest one
  }
  const t = new Date(Date.UTC(yy, m, d));
  return t.getUTCMonth() === m && t.getUTCDate() === Number(d) ? t.toISOString().slice(0, 10) : null;
}
function findDates(text, now) {
  for (const [re, get] of FORMS) {
    const m = re.exec(text);
    if (!m) continue;
    const [a, b] = get(m);
    const e = b ? day(b, now) : '';
    let s = day(a, now, a[2] ? '' : b && b[2]);
    if (!s || e === null) return null;
    if (e && s > e) s = `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`; // 20 December - 5 January 2027
    return { s, e: e === s ? '' : e, at: m.index, len: m[0].length };
  }
  return null;
}
export function datesIn(text, now = Date.now()) {
  const f = findDates(String(text), now);
  return f && { s: f.s, e: f.e };
}

// ---------- Stages written in the description ----------
const ENT = { nbsp: ' ', amp: '&', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', quot: '"', bull: ' ', lt: '<', gt: '>' };
const plain = (h) => String(h || '')
  .replace(/<(br|\/p|\/li|\/div|\/h\d|\/tr|\/td|\/th)[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => (n < 1114112 ? String.fromCodePoint(n) : ' ')).replace(/&(\w+);/g, (a, n) => ENT[n] ?? a);
const nameOf = (s) => s.replace(/\b\d{1,2}[:.]\d\d\s*(am|pm)?\b|\b\d{1,2}\s*(am|pm)\b|\bIST\b/gi, ' ').replace(/\(\s*[,;]?\s*\)/g, ' ')
  .replace(/^[\s•\-–—*:|.,]+/, '').replace(/^stage\s*\d+\s*[:–—-]\s*/i, '').replace(/\s+(on|by|till|until|from|is|:)\s*$/i, '')
  .replace(/(\s*,)+(\s*to)?\s*$|\s+(to|at)\s*$/i, '').replace(/\s*,\s*,\s*/g, ', ').replace(/:\s*at\b/i, ' at')
  .replace(/[\s\-–—*:|.,(]+$/, '').replace(/\s+/g, ' ').trim();

export function stagesFromText(html, now = Date.now()) {
  const lines = plain(html).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out = [];
  lines.forEach((line, i) => {
    if (line.length > 120) return;
    const f = findDates(line, now);
    if (!f) return;
    let n = nameOf(`${line.slice(0, f.at)} ${line.slice(f.at + f.len)}`);
    if (!n || /^(dates?|when|on|online|offline|tentative(ly)?|proposed|tentatively after|proposed date)$/i.test(n)) {
      const above = lines[i - 1] || '';
      n = above.length <= 80 && !findDates(above, now) ? nameOf(above) : '';
      if (/^(event details?|important dates?.*|timeline.*|schedule.*|key dates.*)$/i.test(n)) n = 'Event';
    }
    if (n.length < 4 || n.split(' ').length > 11) return;
    const k = stageKind(n);
    if (k === 'other' && !/mentor|judg|evaluat|bootcamp|ceremony|deadline/i.test(n)) return;
    out.push({ n, k, s: f.s, e: f.e });
  });
  return out;
}

// ---------- One list per event ----------
const IST = 5.5 * 3600000; // most of these events are in India, so days are compared on Indian time
const dayOf = (x) => !x ? '' : x.length === 10 ? x : new Date(Date.parse(x) + IST).toISOString().slice(0, 10);
const when = (x) => Date.parse(x.length === 10 ? `${x}T12:00:00Z` : x);
export const lastDay = (stages = []) => Math.max(0, ...stages.map((x) => x.e || x.s)
  .map((x) => Date.parse(x.length === 10 ? `${x}T23:59:59Z` : x)).filter(Number.isFinite));

// Earlier items win: give the site's own dates first, the description's after.
export function tidy(list) {
  const out = [];
  for (const x of list) {
    if (!x.n || !(x.s || x.e) || !Number.isFinite(when(x.s || x.e))) continue;
    const same = out.some((o) => o.k === x.k && (dayOf(o.s) === dayOf(x.s) || dayOf(o.e || o.s) === dayOf(x.e || x.s)));
    if (!same) out.push({ n: x.n.slice(0, 90), k: x.k, s: x.s || '', e: x.e || '' });
  }
  return out.sort((a, b) => when(a.s || a.e) - when(b.s || b.e)).slice(0, 14);
}

const isoOr = (d) => { const t = d ? new Date(String(d).replace(' ', 'T')) : null; return t && Number.isFinite(+t) ? t.toISOString() : ''; };
const stage = (n, s, e, k) => { const name = nameOf(String(n || '').trim()); return { n: name, k: k || stageKind(name), s: isoOr(s) || isoOr(e), e: s ? isoOr(e) : '' }; };

export function fromUnstop(c, now = Date.now()) {
  const rounds = (c.rounds || []).map((r) => {
    const d = (r.details || [])[0] || {};
    return stage(d.title || r.title || 'Round', r.start_date || d.start_date, r.end_date || d.end_date);
  });
  const dates = (c.datesToshow || []).map((d) => stage(d.title, d.important_date));
  return tidy([...rounds, ...dates, ...stagesFromText(c.details, now)]);
}

export function fromDevpost(html) {
  const out = [];
  for (const [, row] of String(html).matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)];
    if (cells.length < 3) continue;
    const at = (i) => /data-iso-date="([^"]+)"/.exec(cells[i][1])?.[1];
    out.push(stage(plain(cells[0][2]), at(1), at(2)));
  }
  return tidy(out);
}

export function fromDevfolio(h, now = Date.now()) {
  const s = h.hackathon_setting || {};
  return tidy([
    stage('Judging', s.judging_starts_at, s.judging_ends_at, 'other'),
    stage('Winners announced', s.winner_announce_at, null, 'result'),
    ...stagesFromText(h.desc, now),
  ]);
}

async function get(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(String(r.status));
  return r;
}
// The event's own page: its stages, and the entry rules it states ({ stages, rules }).
async function pageOf(row, now) {
  const links = row.links.split(' ').map((l) => l.slice(l.indexOf('|') + 1));
  const unstop = links.find((u) => /^https:\/\/unstop\.com\/.*-\d+$/.test(u));
  if (unstop) {
    const j = await (await get(`https://unstop.com/api/public/competition/${unstop.match(/(\d+)$/)[1]}`)).json();
    const c = j.data?.competition || j.data || {};
    const rr = c.regnRequirements || {};
    const eligible = (c.filters || []).filter((f) => /eligib/i.test(f.type || '')).map((f) => f.name).filter(Boolean);
    return { stages: fromUnstop(c, now), rules: rulesOf({ text: plain(c.details), kind: row.kind, min: rr.min_team_size ?? c.min_team_size, max: rr.max_team_size ?? c.max_team_size, eligible }) };
  }
  const devfolio = links.map((u) => /^https:\/\/([\w-]+)\.devfolio\.co\/?$/.exec(u)).find(Boolean);
  if (devfolio) {
    const h = await (await get(`https://api.devfolio.co/api/hackathons/${devfolio[1]}`)).json();
    const hs = h.hackathon_setting || {};
    return { stages: fromDevfolio(h, now), rules: rulesOf({ text: plain(h.desc), kind: row.kind, min: hs.team_min, max: hs.team_size }) };
  }
  const devpost = links.map((u) => /^https:\/\/([\w-]+)\.devpost\.com\/?$/.exec(u)).find(Boolean);
  if (devpost) return { stages: fromDevpost(await (await get(`https://${devpost[1]}.devpost.com/details/dates`)).text()), rules: {} };
  return { stages: [], rules: {} };
}

// Adds stages to every row. Each event's page is read again only once a day, a few at a time;
// a page that doesn't load keeps the stages it had.
export async function addStages(rows, oldRows = [], now = Date.now()) {
  const old = new Map(oldRows.map((r) => [r.id, r]));
  const todo = [];
  for (const r of rows) {
    const o = old.get(r.id);
    if (o?.stages) { r.stages = o.stages; r.stagesAt = o.stagesAt; if (o.pageRules) r.pageRules = o.pageRules; }
    if (!r.stagesAt || now - Date.parse(r.stagesAt) > 20 * 3600000) todo.push(r);
  }
  let read = 0, failed = 0;
  const work = async (list, pause = 0) => {
    for (let r; (r = list.pop());) {
      try { const p = await pageOf(r, now); r.stages = p.stages; r.pageRules = p.rules; r.stagesAt = new Date(now).toISOString(); read += 1; } catch { failed += 1; r.stages ||= []; }
      if (pause) await new Promise((go) => setTimeout(go, pause));
    }
  };
  // Devpost: one page at a time, unhurried. The others: five at a time.
  const devpost = todo.filter((r) => /devpost\.com/.test(r.links));
  const rest = todo.filter((r) => !/devpost\.com/.test(r.links));
  await Promise.all([work(devpost, 700), ...Array.from({ length: 5 }, () => work(rest))]);
  return { read, failed };
}

// Events whose applications closed leave the sites' lists, but their later stages still matter to
// the people who applied, so they stay (marked closed) until the last stage is over.
export function carryClosed(oldRows, rows, now = Date.now()) {
  const have = new Set(rows.flatMap((r) => [r.id, r.url]));
  return oldRows
    .filter((r) => !have.has(r.id) && !have.has(r.url) && r.deadline && Date.parse(r.deadline) < now && lastDay(r.stages) >= now)
    .map((r) => ({ ...r, closed: true }));
}
