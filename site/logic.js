// HackRadar: the parts of the site that decide what shows. No page code here,
// so the tests can run it in Node and the page can import the same file.

export const TOPICS = {
  ai: 'AI', agriculture: 'Agriculture', health: 'Health', fintech: 'Fintech',
  web3: 'Web3', climate: 'Climate', education: 'Education', cyber: 'Cyber security',
  hardware: 'Hardware & IoT', gaming: 'Gaming & XR', social: 'Social good',
  mobility: 'Mobility & space', business: 'Business', devtools: 'Dev tools',
};

export const KINDS = { hackathon: 'Hackathons', ideathon: 'Ideathons', workshop: 'Workshops' };

export const PLACES = {
  'online-intl': 'Online · worldwide',
  'online-india': 'Online · India',
  'in-person': 'In person · India',
};

const DAY = 86400000;

// Only plain web links ever become clickable.
export function safeUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

// "Devpost|https://a Unstop|https://b" -> [{ source, url }]
export function parseLinks(links = '', fallback = '') {
  const out = [];
  for (const part of String(links).split(/\s+/)) {
    const bar = part.indexOf('|');
    if (bar < 1) continue;
    const url = safeUrl(part.slice(bar + 1));
    if (url) out.push({ source: part.slice(0, bar), url });
  }
  if (!out.length && safeUrl(fallback)) out.push({ source: 'Website', url: safeUrl(fallback) });
  return out;
}

export function topicsOf(e) {
  return String(e.categories || '').split(',').map((t) => t.trim()).filter(Boolean);
}

export function placeOf(e) {
  if (e.scope === 'offline' || e.mode === 'offline' || e.mode === 'hybrid') return 'in-person';
  return e.scope === 'online-india' ? 'online-india' : 'online-intl';
}

// A good fit = shares a topic the visitor picked. No topics picked = nothing is marked.
export function isFit(e, topics = []) {
  if (!topics.length) return false;
  const mine = new Set(topics);
  return topicsOf(e).some((t) => mine.has(t));
}

export function dueAt(e) {
  const t = Date.parse(e.deadline || e.end || '');
  return Number.isFinite(t) ? t : null;
}

const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Calendar days in the visitor's own time zone: a deadline later today is 0.
export function daysLeft(e, now = Date.now()) {
  const t = dueAt(e);
  if (t == null) return null;
  return Math.round((midnight(t) - midnight(now)) / DAY);
}

export function dueLabel(e, now = Date.now()) {
  const d = daysLeft(e, now);
  if (d == null) return 'No deadline listed';
  if (d < 0 || dueAt(e) < now) return 'Closed';
  if (d === 0) return 'Closes today';
  if (d === 1) return 'Closes tomorrow';
  return `${d} days left`;
}

// Everything a visitor can narrow the list by. Empty filters keep everything.
export function matches(e, f = {}, now = Date.now()) {
  const t = dueAt(e);
  if (t != null && t < now) return false; // applications closed since the last refresh
  if (f.place && f.place !== 'all' && placeOf(e) !== f.place) return false;
  if (f.kind && f.kind !== 'all' && e.kind !== f.kind) return false;
  if (f.topic && f.topic !== 'all' && !topicsOf(e).includes(f.topic)) return false;
  if (f.onlyFit && !isFit(e, f.topics || [])) return false;
  if (f.status && (f.statuses || {})[e.id] !== f.status) return false;
  if (f.q) {
    const hay = [e.name, e.org, e.city, e.country, e.themes, e.sources].join(' ').toLowerCase();
    for (const word of String(f.q).toLowerCase().split(/\s+/).filter(Boolean)) {
      if (!hay.includes(word)) return false;
    }
  }
  return true;
}

// Soonest deadline first; with topics picked, good fits go first.
export function sortEvents(list, topics = []) {
  return [...list].sort((a, b) => {
    if (topics.length) {
      const fa = isFit(a, topics) ? 0 : 1;
      const fb = isFit(b, topics) ? 0 : 1;
      if (fa !== fb) return fa - fb;
    }
    return (dueAt(a) ?? Infinity) - (dueAt(b) ?? Infinity);
  });
}

const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

// Weeks (Monday first) of the given month; each day lists the events whose deadline falls on it.
export function monthGrid(year, month, events) {
  const byDay = new Map();
  for (const e of events) {
    const t = dueAt(e);
    if (t == null) continue;
    const k = dayKey(t);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= days; d++) {
    const t = new Date(year, month, d).getTime();
    cells.push({ day: d, events: byDay.get(dayKey(t)) || [] });
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shortDate(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function eventDates(e) {
  const a = shortDate(e.start);
  const b = shortDate(e.end);
  if (a && b && a !== b) return `${a} – ${b}`;
  return a || b || '';
}

export const STATUSES = { interested: 'Interested', applied: 'Applied', skip: 'Not for me' };
