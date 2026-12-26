// HackRadar: the Hackathon tracker dashboard's own scripts, running on a plain website.
// The small `dash` / `claude` stand-in below replaces what claude.ai gives the dashboard:
// the event list comes from hackathons.json, and each visitor's statuses and project are
// kept in this browser (localStorage). Only teams (teams.js) are kept on the site's server.
(function () {
  'use strict';

  // ---------- Stand-in for the dashboard runtime ----------
  const store = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem('hackradar.' + key)) ?? fallback; } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('hackradar.' + key, JSON.stringify(value)); } catch { /* private mode */ }
    },
  };
  const sets = { hackathons: { status: 'loading', data: [] } };
  // When each thing was last changed here, so this device and your account can be merged (logic.js).
  const stamp = (key) => { const st = store.get('stamps', {}); st[key] = Date.now(); store.set('stamps', st); };
  const savedFns = [];
  const saved = (what) => { for (const fn of savedFns) { try { fn(what); } catch (e) { console.error(e); } } };
  const draws = new Map();
  const listeners = [];
  const calcs = {};

  function source(id) {
    if (id === 'statuses') return { status: 'ok', data: Object.entries(store.get('statuses', {})).map(([k, s]) => ({ id: k, status: s })) };
    if (id === 'project') { const p = store.get('project', null); return { status: 'ok', data: p ? [p] : [] }; }
    return sets[id] || { status: 'missing', data: [] };
  }
  function run(name) {
    const fn = draws.get(name);
    if (!fn) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      try { fn(el); } catch (e) { console.error('draw ' + name, e); }
    });
  }
  function changed() {
    for (const name of draws.keys()) run(name);
    for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } }
  }
  window.dash = {
    data(id) {
      const c = calcs[id];
      if (!c) return source(id);
      const ins = c.inputs.map((i) => window.dash.data(i));
      const bad = ins.find((x) => x.status !== 'ok');
      if (bad) return { status: bad.status, data: null };
      return { status: 'ok', data: c.fn(...ins.map((x) => x.data)) };
    },
    draw(name, fn) { if (fn) draws.set(name, fn); run(name); },
    calc(id, def) { calcs[id] = def; },
    onData(fn) { listeners.push(fn); fn(); },
    setLink(name) { history.replaceState(null, '', '#' + name); },
  };
  window.claude = {
    async use(what) {
      if (what === 'user') return { id: async () => 'me' };
      return {
        doc: (path) => ({
          async set(obj) {
            if (path.includes('/tracker/status/')) {
              const id = decodeURIComponent(path.split('/').pop());
              const m = store.get('statuses', {});
              if (obj.status) m[id] = obj.status; else delete m[id];
              store.set('statuses', m);
              // Keep a copy of the event, so it stays in the tracker after it leaves the list.
              const kept = store.get('tracked', {});
              const row = sets.hackathons.data.find((r) => r.id === id);
              if (!obj.status) delete kept[id]; else if (row) kept[id] = row;
              store.set('tracked', kept);
              stamp('s:' + id);
              changed(); saved('status');
              return;
            } else if (path.endsWith('/project')) {
              store.set('project', obj);
              stamp('p');
              changed(); saved('project');
              return;
            }
            changed();
          },
        }),
      };
    },
  };
  // Dates the visitor added to an event themselves: { <event id>: [{ n, k, s }] }.
  window.HR_DATES = {
    of: (id) => store.get('dates', {})[id] || [],
    save(id, list) {
      const all = store.get('dates', {});
      if (list.length) all[id] = list; else delete all[id];
      store.set('dates', all);
      stamp('d:' + id);
      changed(); saved('date');
    },
  };
  // For account.js: everything saved on this device, in one piece, and a way to put a merged copy back.
  const KEYS = ['statuses', 'dates', 'project', 'tracked', 'stamps'];
  window.HR_STORE = {
    snapshot: () => Object.fromEntries(KEYS.map((k) => [k, store.get(k, k === 'project' ? null : {})])),
    replace(d) {
      for (const k of KEYS) { if (k === 'project' && !d.project) { try { localStorage.removeItem('hackradar.project'); } catch {} } else store.set(k, d[k] || {}); }
      if (sets.hackathons.status === 'ok') { // events tracked on another device that left the list
        const rows = sets.hackathons.data, have = new Set(rows.map((r) => r.id));
        for (const [id, row] of Object.entries(d.tracked || {})) if (d.statuses && d.statuses[id] && !have.has(id)) rows.unshift({ ...row, closed: true });
      }
      changed();
    },
    clear() { for (const k of KEYS) { try { localStorage.removeItem('hackradar.' + k); } catch {} } changed(); },
    onSave(fn) { savedFns.push(fn); },
  };
  // Events of your teams that aren't in the list (any more).
  let extra = [];
  function addExtra(rows) {
    const have = new Set(rows.map((r) => r.id));
    for (const e of extra) if (!have.has(e.id)) rows.push({ themes: '', categories: '', prize: '', country: '', links: e.url ? `Listing|${e.url}` : '', ...e });
  }
  window.HR_CHANGED = changed;
  window.HR_EXTRA = (events) => { extra = [...events, ...extra.filter((x) => !events.some((e) => e.id === x.id))]; if (sets.hackathons.status === 'ok') addExtra(sets.hackathons.data); };
  window.HR_LOADED = (rows, meta) => {
    addExtra(rows);
    // Events you track: refresh the saved copies, and bring back any that left the list.
    const st = store.get('statuses', {}), kept = store.get('tracked', {}), next = {};
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of Object.keys(st)) {
      if (byId.has(id)) next[id] = byId.get(id);
      else if (kept[id]) { next[id] = { ...kept[id], closed: true }; rows.unshift(next[id]); }
    }
    store.set('tracked', next);
    sets.hackathons = { status: 'ok', data: rows };
    sets.meta = { status: 'ok', data: meta ? [meta] : [] };
    changed();
  };
  window.HR_FAILED = () => { sets.hackathons = { status: 'error', data: [] }; changed(); };
})();

// ---------- Shared state and helpers ----------
window.HT = {
  filters: { kind: 'hackathon', mode: 'all', city: '', status: '', week: false, fit: false, q: '', after: '', by: 'deadline' },
  STATUSES: ['interested', 'applied', 'shortlisted', 'rejected', 'going'],
  TRACKED: ['interested', 'applied', 'shortlisted', 'going'], // statuses that show the stage tracker
  isOpen: (r) => !r.closed && (!r.deadline || Date.parse(r.deadline) >= Date.now()),
  DAY: 86400000,
  isHttp: (u) => typeof u === 'string' && /^https?:\/\//i.test(u),
  fmtDate: (s) => s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '',
  // Same category ids as CATEGORIES in fetch.mjs (used here to read the project idea).
  CATS: {
    ai: /\b(ai|artificial intelligence|machine learning|ml|deep learning|llms?|gen ?ai|generative|agents?|agentic|nlp|computer vision|neural|gpt|chatbot|data science|assistant)\b/i,
    agriculture: /\b(agri\w*|agriculture|farm\w*|crops?|soil|harvest|irrigation|livestock|dairy|food|rural|plants?)\b/i,
    health: /\b(health\w*|medical|medicine|healthcare|hospital|clinical|patients?|biotech|drug|mental|diagnos\w*|fitness|doctor)\b/i,
    fintech: /\b(fintech|finance|financial|banking|bank|payments?|upi|trading|insurance|lending|wealth|stock|invest\w*|money|budget)\b/i,
    web3: /\b(blockchain|web3|crypto\w*|defi|smart contracts?|ethereum|solana|nft|dao|decentrali[sz]ed)\b/i,
    climate: /\b(climate|sustainab\w*|green|energy|environment\w*|carbon|renewable|solar|ev|electric vehicle|water|waste|recycl\w*|pollution)\b/i,
    education: /\b(education|edtech|learning|students?|teaching|teachers?|classroom|tutor\w*|exam\w*|study)\b/i,
    cyber: /\b(cyber\w*|security|ctf|hacking|privacy|forensics|osint|malware|phishing|fraud)\b/i,
    hardware: /\b(hardware|iot|robot\w*|embedded|drones?|electronics|circuits?|fpga|sensors?|arduino|raspberry|wearable)\b/i,
    gaming: /\b(games?|gaming|gamedev|ar|vr|xr|metaverse|unity|esports)\b/i,
    social: /\b(social|civic|accessib\w*|government|smart city|disaster|police|women|safety|ngo|community|disabilit\w*|elderly)\b/i,
    mobility: /\b(mobility|automotive|transport\w*|traffic|logistics|supply chain|delivery|aviation|aerospace|space|satellite|vehicles?)\b/i,
    business: /\b(business|startup|entrepreneur\w*|marketing|consulting|e-?commerce|retail|shop\w*|sales)\b/i,
    devtools: /\b(productivity|developer|dev ?tools|devops|cloud|automation|automate|workflow|open source|apis?|saas|voice|laptop|desktop|remote control)\b/i,
  },
  CAT_LABEL: { ai: 'AI', agriculture: 'Agriculture', health: 'Health', fintech: 'Fintech', web3: 'Web3', climate: 'Climate', education: 'Education', cyber: 'Cyber', hardware: 'Hardware', gaming: 'Gaming', social: 'Social good', mobility: 'Mobility', business: 'Business', devtools: 'Productivity' },
  EMPTY: { idea: '', categories: [], open: true },
  detect(text) { return Object.keys(this.CATS).filter((k) => this.CATS[k].test(text || '')); },
  savedProject() {
    const p = dash.data('project');
    const row = p.status === 'ok' && p.data && p.data[0];
    if (!row || !row.categories) return null;
    const cats = Array.isArray(row.categories) ? row.categories : String(row.categories).split(',').filter(Boolean);
    return { idea: row.idea || '', categories: cats, open: row.open !== false };
  },
  live: null, // categories being edited on the page, before Save
  project() { return this.live || this.savedProject() || this.EMPTY; },
  matchOf(r, prof) {
    const p = prof || this.project();
    if (!p.categories.length) return null; // no project picked: nothing is marked
    const cats = String(r.categories || '').split(',').filter(Boolean);
    const hit = cats.filter((c) => p.categories.includes(c));
    if (hit.length) return hit.map((c) => this.CAT_LABEL[c] || c);
    if (p.open && (r.open === true || r.open === 'true')) return ['Open theme'];
    return null;
  },
  statusMap() {
    const s = dash.data('statuses');
    const m = {};
    if (s.status === 'ok') for (const r of s.data) if (r.status) m[r.id] = r.status;
    return m;
  },
  openRows() {
    const h = dash.data('hackathons');
    if (h.status !== 'ok') return null;
    const st = this.statusMap(); // an event you track stays after applications close
    return h.data.filter((r) => this.isOpen(r) || this.TRACKED.includes(st[r.id]));
  },
};

dash.calc('summary', {
  inputs: ['hackathons', 'statuses', 'project'],
  fn: (hackathons, statuses, project) => {
    const now = Date.now();
    const open = hackathons.filter(HT.isOpen);
    const st = {};
    for (const s of statuses) if (s.status) st[s.id] = s.status;
    const prof = HT.project();
    return [{
      total: open.filter((r) => (r.kind || 'hackathon') === 'hackathon').length,
      ideas: open.filter((r) => r.kind === 'ideathon').length,
      works: open.filter((r) => r.kind === 'workshop').length,
      match: prof.categories.length ? open.filter((r) => HT.matchOf(r, prof)).length : null,
      week: open.filter((r) => r.deadline && Date.parse(r.deadline) - now <= 7 * 86400000).length,
      applied: hackathons.filter((r) => ['applied', 'shortlisted', 'going'].includes(st[r.id])).length,
    }];
  },
});

for (const f of ['total', 'ideas', 'works', 'week', 'applied']) {
  dash.draw(f, (el) => {
    const s = dash.data('summary');
    el.textContent = s.status === 'ok' && s.data && s.data[0] ? String(s.data[0][f]) : '—';
  });
}
dash.draw('matchline', (span) => {
  const s = dash.data('summary');
  const n = s.status === 'ok' && s.data && s.data[0] ? s.data[0].match : null;
  if (n == null) { span.replaceChildren(); return; }
  const b = document.createElement('b');
  b.textContent = String(n);
  span.replaceChildren(b, ' match your project, ');
});
dash.draw('updated', (span) => {
  const m = dash.data('meta');
  const at = m.status === 'ok' && m.data && m.data[0] ? Date.parse(m.data[0].updated) : NaN;
  if (!Number.isFinite(at)) { span.textContent = ''; return; }
  const h = Math.round((Date.now() - at) / 3600000);
  span.textContent = 'Updated ' + (h < 1 ? 'less than an hour ago' : h < 24 ? h + ' h ago' : Math.round(h / 24) + ' days ago') + '. ';
});

// ---------- Tabs: List / My tracker / Calendar ----------
function showTab(name) {
  if (!['list', 'tracker', 'calendar'].includes(name)) name = 'list';
  document.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  for (const id of ['list', 'tracker', 'calendar']) document.querySelectorAll('#' + id).forEach((p) => { p.hidden = id !== name; });
  if (name === 'calendar') { dash.draw('calmonth'); dash.draw('cal'); }
  if (name === 'list') { dash.draw('rows'); }
  if (name === 'tracker') { dash.draw('tracker'); }
  document.querySelectorAll('#filters').forEach((f) => { f.hidden = name === 'tracker'; });
  try { dash.setLink(name); } catch {}
}
window.HT.showTab = showTab;
document.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
document.querySelectorAll('[role="tablist"]').forEach((list) => list.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const tabs = [...list.querySelectorAll('[data-tab]')];
  const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
  next.focus(); showTab(next.dataset.tab);
}));
if (location.hash) showTab(location.hash.slice(1));

// ---------- Filtering and the list ----------
function visibleRows() {
  const rows = HT.openRows();
  if (!rows) return null;
  const F = HT.filters, st = HT.statusMap(), now = Date.now(), q = F.q.trim().toLowerCase();
  const prof = HT.project();
  return rows.filter((r) => {
    if (F.kind && (r.kind || 'hackathon') !== F.kind) return false;
    if (F.mode === 'online' && r.mode !== 'online') return false;
    if (F.mode === 'india' && r.mode === 'online') return false;
    if (F.city && r.city !== F.city) return false;
    if (F.after && !HT.onOrAfter(r, F.after, F.by)) return false;
    if (F.week && !(HT.isOpen(r) && r.deadline && Date.parse(r.deadline) - now <= 7 * HT.DAY)) return false;
    if (F.fit && !HT.matchOf(r, prof)) return false;
    const s = st[r.id] || '';
    if (F.status === '__none' && s) return false;
    if (F.status === '__any' && !s) return false;
    if (F.status && !F.status.startsWith('__') && s !== F.status) return false;
    if (q && ![r.name, r.org, r.themes, r.city].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
}
window.HT.visibleRows = visibleRows;

async function saveStatus(id, status) {
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  await db.doc(`data/users/${await user.id()}/tracker/status/${encodeURIComponent(id)}`).set({ status, at: new Date().toISOString() });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function link(text, url, cls) {
  if (!HT.isHttp(url)) return el('span', cls, text);
  const a = el('a', cls, text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a;
}
// Who can enter (team size, a woman member, students only) and the existing-project rule.
function rulesLine(r) {
  const x = HRLogic.rulesOf(r);
  const box = el('div', 'ht-rules');
  box.setAttribute('aria-label', 'Who can enter');
  for (const w of x.who) box.append(el('span', 'ht-rule', w));
  const ex = el('span', 'ht-rule ex' + (x.existingKey ? ' ' + x.existingKey : ' unknown'), 'Existing project: ' + x.existing);
  ex.title = { allowed: 'You may submit a project you started before', build: 'The project must be built during the event', idea: 'Only an idea or presentation is asked for' }[x.existingKey] || 'The listing doesn’t say whether an existing project may be submitted';
  box.append(ex);
  return box;
}
function statusBox(r, s) {
  const sel = el('select', 'ht-status' + (s ? ' has' : ''));
  sel.setAttribute('aria-label', 'My status for ' + r.name);
  sel.append(new Option('Set status', ''), ...HT.STATUSES.map((x) => new Option(x[0].toUpperCase() + x.slice(1), x)));
  sel.value = s;
  sel.addEventListener('change', () => { sel.classList.toggle('has', !!sel.value); saveStatus(r.id, sel.value); });
  return sel;
}

// ---------- Stage tracker: every date of an event you marked ----------
// A stage is { n: name, k: kind, s: start, e: end }; s and e are a full time, or just a day ('2027-01-05').
const ADDABLE = [['submit', 'PPT / idea submission'], ['shortlist', 'Shortlist'], ['submit', 'Final submission'], ['event', 'Final hackathon'], ['result', 'Result day'], ['other', 'Something else']];
const EXPECTED = { submit: 'submission', shortlist: 'shortlist', event: 'event day', result: 'result day' };
function timeOf(x, endOfDay) {
  if (!x) return NaN;
  if (x.length !== 10) return Date.parse(x);
  const [y, m, d] = x.split('-').map(Number);
  return +(endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d));
}
const midnight = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const sameDay = (a, b) => +midnight(a) === +midnight(b);
// Forms are due by their end; everything else counts down to its start.
function dueOf(x) {
  const start = timeOf(x.s, !x.e), end = x.e ? timeOf(x.e, true) : start;
  const due = x.k === 'reg' || x.k === 'submit' ? end : start;
  return { start, end, due };
}
HT.stagesOf = (r) => {
  const list = [...(r.stages || []), ...HR_DATES.of(r.id).map((x, i) => ({ ...x, mine: i + 1 })), ...HRTeams.datesOf(r.id)].map((x) => ({ ...x, ...dueOf(x) }));
  const add = (x) => list.push({ ...x, ...dueOf(x) });
  if (r.deadline && !list.some((x) => (x.k === 'reg' || x.k === 'submit') && sameDay(x.end, Date.parse(r.deadline)))) add({ n: 'Apply by', k: 'reg', s: r.deadline });
  const devpostOnly = r.sources === 'Devpost'; // there, start and end are the submission window
  if (r.start && !devpostOnly && !list.some((x) => x.k === 'event' && sameDay(x.start, Date.parse(r.start)))) add({ n: r.kind === 'workshop' ? 'Workshop' : 'Event', k: 'event', s: r.start, e: r.end || '' });
  const now = Date.now();
  for (const x of list) x.over = x.end < now;
  return list.filter((x) => Number.isFinite(x.due)).sort((a, b) => a.due - b.due);
};
// The first day of the event itself, as far as anyone has said.
function eventDay(r) {
  const own = HT.stagesOf(r).filter((x) => x.k === 'event');
  if (own.length) return own[own.length - 1].start;
  return r.end && !r.deadline ? Date.parse(r.end) : NaN;
}
HT.onOrAfter = (r, day, by) => (by === 'event' ? eventDay(r) : Date.parse(r.deadline || r.start || '')) >= timeOf(day);

function whenText(x) {
  if (x.k === 'reg' || x.k === 'submit') return (x.e ? 'by ' : '') + HT.fmtDate(x.due);
  return sameDay(x.start, x.end) ? HT.fmtDate(x.start) : HT.fmtDate(x.start) + ' – ' + HT.fmtDate(x.end);
}
function leftText(x) {
  if (x.over) return 'Done';
  const days = Math.round((midnight(x.due) - midnight(Date.now())) / HT.DAY);
  if (days < 0) return 'On now';
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}

function trackBox(r) {
  const box = el('div', 'ht-track');
  const all = HT.stagesOf(r);
  const next = all.find((x) => !x.over);
  const note = el('p', 'ht-err'); note.setAttribute('role', 'status');
  const ol = el('ol', 'ht-steps');
  for (const x of all) {
    const li = el('li', x.over ? 'over' : x === next ? 'next' : '');
    const sn = el('span', 'ht-step-n', HRLogic.shortStage(x.n, r.name));
    if (sn.textContent !== x.n) sn.title = x.n;
    li.append(sn);
    const line = el('span', 'ht-step-d num', whenText(x));
    line.append(el('b', '', leftText(x)));
    li.append(line);
    if (x.mine || x.team) {
      const del = el('button', 'ht-x', '×'); del.type = 'button';
      del.setAttribute('aria-label', `Remove ${x.n}`);
      del.addEventListener('click', () => {
        if (x.team) HRTeams.removeDate(x.team, x.id).catch((e) => { note.textContent = e.message; });
        else HR_DATES.save(r.id, HR_DATES.of(r.id).filter((_, i) => i + 1 !== x.mine));
      });
      li.append(del);
    }
    ol.append(li);
  }
  if (all.length) box.append(ol);

  const foot = el('div', 'ht-track-foot');
  const missing = r.kind === 'workshop' ? [] : Object.keys(EXPECTED).filter((k) => !all.some((x) => x.k === k)).map((k) => EXPECTED[k]);
  if (missing.length) foot.append(el('span', 'ht-meta', `Not announced on the listing yet: ${missing.join(', ')}.`));
  const form = el('form', 'ht-addform');
  form.hidden = true;
  const what = el('select', 'dash-select'); what.setAttribute('aria-label', 'Which date');
  ADDABLE.forEach(([, label], i) => what.append(new Option(label, String(i))));
  const name = el('input', 'ht-input'); name.placeholder = 'Name it'; name.maxLength = 60; name.hidden = true; name.setAttribute('aria-label', 'Name of the date');
  what.addEventListener('change', () => { name.hidden = ADDABLE[+what.value][0] !== 'other'; });
  const date = el('input', 'ht-input'); date.type = 'date'; date.required = true; date.setAttribute('aria-label', 'Date');
  const ok = el('button', 'ht-btn primary', 'Add'); ok.type = 'submit';
  form.append(what, name, date, ok);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!date.value) return;
    const [k, label] = ADDABLE[+what.value];
    const added = { n: (k === 'other' && name.value.trim()) || label, k, s: date.value };
    const team = HRTeams.of(r.id)[0]; // in a team, everyone gets the date
    if (!team) { HR_DATES.save(r.id, [...HR_DATES.of(r.id), added]); return; }
    HRTeams.addDate(team.id, added).catch((err) => { note.textContent = err.message; });
  });
  const open = el('button', 'ht-btn', '+ Add a date'); open.type = 'button';
  open.addEventListener('click', () => { form.hidden = false; open.hidden = true; what.focus(); });
  foot.append(open, form);
  if (HT.statusMap()[r.id] === 'going') { const g = googleLink(r); if (g) foot.append(g); }
  foot.append(note);
  box.append(foot);
  const teams = HRTeams.panel(r);
  if (teams) box.append(teams);
  return box;
}

// ---------- Calendar export: events you're Going to ----------
// Every date still to come of each Going event (all of them if none are left), as calendar entries.
function calItemsOf(r) {
  const all = HT.stagesOf(r);
  const left = all.filter((x) => !x.over);
  return HRLogic.calItems(r, (left.length ? left : all).map(({ n, k, s, e }) => ({ n, k, s, e })));
}
function goingRows() {
  const h = dash.data('hackathons');
  if (h.status !== 'ok') return [];
  const st = HT.statusMap();
  return h.data.filter((r) => st[r.id] === 'going');
}
function downloadIcs() {
  const items = goingRows().flatMap(calItemsOf);
  if (!items.length) return false;
  const url = URL.createObjectURL(new Blob([HRLogic.ics(items)], { type: 'text/calendar;charset=utf-8' }));
  const a = el('a'); a.href = url; a.download = 'hackradar-going.ics';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}
// The bar at the top of My tracker and Calendar: one .ics file with every Going event.
function exportBar() {
  const n = goingRows().length;
  const bar = el('div', 'ht-export');
  const b = el('button', 'ht-btn' + (n ? ' primary' : ''), n ? `Add ${n === 1 ? 'my Going event' : `my ${n} Going events`} to my calendar` : 'Add Going events to my calendar');
  b.type = 'button';
  const msg = el('span', 'ht-meta');
  msg.textContent = n ? 'Downloads an .ics file: open it to add every date to Google Calendar, Apple Calendar or Outlook.' : 'Set an event to Going and its dates can go to your calendar.';
  b.disabled = !n;
  b.addEventListener('click', () => { if (downloadIcs()) msg.textContent = 'Downloaded hackradar-going.ics. Open it, or in Google Calendar: Settings, Import.'; });
  bar.append(b, msg);
  return bar;
}
HT.exportBar = exportBar;
// One event straight into Google Calendar: its main date, or the next one coming.
function googleLink(r) {
  const items = calItemsOf(r);
  if (!items.length) return null;
  const main = items.find((x) => x.uid.includes('-event@')) || items[0];
  const a = el('a', 'ht-btn', 'Add to Google Calendar');
  a.href = HRLogic.googleUrl(main); a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.title = main.title;
  return a;
}

// The My tracker tab: what's coming up across every event you track, then each event in full.
dash.draw('tracker', (root) => {
  const h = dash.data('hackathons');
  if (h.status !== 'ok') { root.replaceChildren(el('p', 'ht-empty', h.status === 'error' ? 'The list didn’t load. Reload the page to try again.' : 'Loading…')); return; }
  const st = HT.statusMap();
  const mine = h.data.filter((r) => HT.TRACKED.includes(st[r.id]));
  if (!mine.length) { root.replaceChildren(el('p', 'ht-empty', 'Nothing here yet. Set an event to Interested in the list, and all its dates show up here.')); return; }

  const soon = mine.flatMap((r) => HT.stagesOf(r).filter((x) => !x.over).map((x) => ({ r, x }))).sort((a, b) => a.x.due - b.x.due);
  const agenda = el('ol', 'ht-agenda');
  for (const { r, x } of soon) {
    const li = el('li');
    const days = Math.round((midnight(x.due) - midnight(Date.now())) / HT.DAY);
    const due = el('div', 'ht-due' + (days <= 0 ? ' today' : days <= 3 ? ' soon' : days <= 7 ? ' week' : ''));
    if (days <= 0) due.append(el('span', 'ht-due-n', leftText(x)));
    else due.append(el('span', 'ht-due-n', String(days)), el('span', 'ht-due-u', days === 1 ? 'day' : 'days'));
    const body = el('div', 'ht-agenda-b');
    body.append(el('div', 'ht-agenda-n', HRLogic.shortStage(x.n, r.name)));
    const meta = el('div', 'ht-meta num'); meta.append(whenText(x) + ' · ', link(r.name, r.url)); body.append(meta);
    li.append(due, body); agenda.append(li);
  }
  const nextDue = (r) => (HT.stagesOf(r).find((x) => !x.over) || { due: Infinity }).due;
  const cards = [...mine].sort((a, b) => nextDue(a) - nextDue(b)).map((r) => {
    const c = el('article', 'ht-mine');
    const top = el('div', 'ht-mine-top'); const t = el('div');
    t.append(link(r.name, r.url, 'ht-name')); if (r.org) t.append(el('div', 'ht-meta', r.org));
    t.append(rulesLine(r));
    top.append(t, statusBox(r, st[r.id])); c.append(top, trackBox(r)); return c;
  });
  root.replaceChildren(
    exportBar(),
    el('h2', 'ht-h2', 'Coming up'), soon.length ? agenda : el('p', 'ht-meta', 'No upcoming dates.'),
    el('h2', 'ht-h2', mine.length === 1 ? 'The event you’re tracking' : `The ${mine.length} events you’re tracking`), ...cards);
});

// Timetable bands for the list.
function band(r, now) {
  if (!HT.isOpen(r)) return { key: '0', label: 'Applications closed, still in your tracker' };
  if (!r.deadline) return { key: 'z', label: 'No deadline listed' };
  const days = (Date.parse(r.deadline) - now) / HT.DAY;
  if (days < 3) return { key: 'a', label: 'Closing in the next 3 days', hot: true };
  if (days < 7) return { key: 'b', label: 'Closing this week' };
  if (days < 14) return { key: 'c', label: 'Closing next week' };
  const d = new Date(r.deadline);
  return { key: 'd' + d.getFullYear() + String(d.getMonth()).padStart(2, '0'), label: 'Closing in ' + d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
}

dash.draw('rows', (tbody) => {
  const h = dash.data('hackathons');
  const msg = (text) => { const tr = el('tr'); const td = el('td', 'ht-empty', text); td.colSpan = 6; tr.append(td); tbody.replaceChildren(tr); };
  if (h.status !== 'ok') { msg(h.status === 'error' ? 'The list didn’t load. Reload the page to try again.' : 'Loading events…'); return; }
  const rows = visibleRows();
  if (!rows.length) { msg('Nothing matches these filters. Try clearing one, or switch to All.'); return; }
  const st = HT.statusMap(), prof = HT.project(), now = Date.now();
  const out = [];
  let lastBand = null;
  const counts = {};
  for (const r of rows) { const b = band(r, now); counts[b.key] = (counts[b.key] || 0) + 1; }
  for (const r of rows) {
    const b = band(r, now);
    if (b.key !== lastBand) {
      lastBand = b.key;
      const g = el('tr', 'grp' + (b.hot ? ' hot' : '')); const th = el('th', '', b.label); th.colSpan = 6;
      th.append(el('span', 'num', String(counts[b.key]))); g.append(th); out.push(g);
    }
    const tr = el('tr', 'ev');
    tr.dataset.key = r.id;
    const s = st[r.id] || '';
    if (s) tr.classList.add('is-' + s);

    const c1 = el('td', 'c-name');
    c1.append(link(r.name, r.url, 'ht-name'));
    const meta = el('div', 'ht-meta');
    if (r.org) meta.append(r.org + ' · ');
    String(r.links || '').split(' ').filter(Boolean).forEach((l, i) => {
      const cut = l.indexOf('|');
      if (i) meta.append(', ');
      meta.append(link(l.slice(0, cut), l.slice(cut + 1)));
    });
    c1.append(meta);
    if (r.themes) c1.append(el('div', 'ht-themes', r.themes));
    const tags = el('div', 'ht-tags');
    const m = HT.matchOf(r, prof);
    if (m) tags.append(el('span', 'ht-chip match', 'Matches: ' + m.join(', ')));
    if (r.kind && r.kind !== 'hackathon') tags.append(el('span', 'ht-chip kind', r.kind === 'ideathon' ? 'Ideathon' : 'Workshop'));
    if (tags.childNodes.length) c1.append(tags);
    c1.append(rulesLine(r));

    const c2 = el('td', 'c-where');
    const w = el('span', 'ht-where');
    w.append(el('span', 'ht-dot ' + (r.scope || (r.mode === 'online' ? 'online-intl' : 'offline'))));
    w.append(r.mode === 'online' ? (r.scope === 'online-india' ? 'Online, India' : 'Online, international') : (r.mode === 'hybrid' ? 'Hybrid, ' : 'In person, ') + (r.city || 'India'));
    c2.append(w);

    const c3 = el('td', 'c-due');
    if (!HT.isOpen(r)) c3.append(el('span', 'ht-meta', 'Closed'));
    else if (r.deadline) {
      const days = Math.floor((Date.parse(r.deadline) - now) / HT.DAY);
      const due = el('div', 'ht-due' + (days <= 0 ? ' today' : days <= 3 ? ' soon' : days <= 7 ? ' week' : ''));
      if (days <= 0) due.append(el('span', 'ht-due-n', 'Today'));
      else { due.append(el('span', 'ht-due-n', String(days))); due.append(el('span', 'ht-due-u', days === 1 ? 'day left' : 'days left')); }
      c3.append(due, el('div', 'ht-meta num', HT.fmtDate(r.deadline)));
    } else c3.append(el('span', 'ht-meta', 'See site'));

    const range = HRLogic.dateRange(r);
    const c4 = el('td', 'c-dates num' + (range ? '' : ' none'), range || 'See site');

    const prize = HRLogic.prizeText(r.prize);
    const c5 = el('td', 'c-prize num' + (r.prize ? '' : ' none'), prize);

    const c6 = el('td', 'c-status');
    c6.append(statusBox(r, s));

    tr.append(c1, c2, c3, c4, c5, c6);
    out.push(tr);
    if (HT.TRACKED.includes(s)) {
      tr.classList.add('has-track');
      const t = el('tr', 'track'); const td = el('td'); td.colSpan = 6;
      td.append(trackBox(r)); t.append(td); out.push(t);
    }
  }
  tbody.replaceChildren(...out);
});

dash.draw('count', (span) => {
  const rows = visibleRows();
  span.textContent = rows ? `${rows.length} shown` : '—';
});

dash.draw('city', (sel) => {
  const rows = HT.openRows() || [];
  const counts = {};
  for (const r of rows) if (r.mode !== 'online' && r.city) counts[r.city] = (counts[r.city] || 0) + 1;
  const cities = Object.keys(counts).sort((a, b) => a.localeCompare(b));
  sel.replaceChildren(new Option('Any city', ''), ...cities.map((c) => new Option(`${c} (${counts[c]})`, c)));
  sel.value = HT.filters.city;
});

function redraw() { dash.draw('rows'); dash.draw('count'); dash.draw('cal'); }
window.HT.redraw = redraw;
function seg(attr, key) {
  document.querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener('click', () => {
    HT.filters[key] = b.getAttribute(attr);
    document.querySelectorAll(`[${attr}]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    redraw();
  }));
}
seg('data-kind', 'kind');
seg('data-mode', 'mode');
document.querySelectorAll('#f-city').forEach((s) => s.addEventListener('change', () => { HT.filters.city = s.value; redraw(); }));
document.querySelectorAll('#f-status').forEach((s) => s.addEventListener('change', () => { HT.filters.status = s.value; redraw(); }));
for (const [id, key] of [['f-week', 'week'], ['f-fit', 'fit']]) {
  document.querySelectorAll('#' + id).forEach((c) => c.addEventListener('change', () => { HT.filters[key] = c.checked; redraw(); }));
}
document.querySelectorAll('#f-by').forEach((s) => s.addEventListener('change', () => { HT.filters.by = s.value; if (HT.filters.after) redraw(); }));
document.querySelectorAll('#f-after').forEach((i) => i.addEventListener('change', () => { HT.filters.after = i.value; document.getElementById('f-after-x').hidden = !i.value; redraw(); }));
document.querySelectorAll('#f-after-x').forEach((b) => b.addEventListener('click', () => { document.getElementById('f-after').value = ''; HT.filters.after = ''; b.hidden = true; redraw(); }));
document.querySelectorAll('#f-q').forEach((i) => i.addEventListener('input', () => { HT.filters.q = i.value; redraw(); }));

// ---------- My project: idea text + categories, saved on this device ----------
const ideaBox = () => document.getElementById('proj-idea');
const catBoxes = () => [...document.querySelectorAll('[data-cat]')];
const openBox = () => document.getElementById('proj-open');
function showProject(p) {
  const box = ideaBox();
  if (box && document.activeElement !== box) box.value = p.idea || '';
  for (const c of catBoxes()) c.checked = p.categories.includes(c.dataset.cat);
  const o = openBox(); if (o) o.checked = p.open !== false;
}
function readForm() {
  return {
    idea: (ideaBox() && ideaBox().value || '').trim(),
    categories: catBoxes().filter((c) => c.checked).map((c) => c.dataset.cat),
    open: openBox() ? openBox().checked : true,
  };
}
function editLive() { HT.live = readForm(); HT.redraw(); dash.draw('projstate'); dash.draw('matchline'); }

catBoxes().forEach((c) => c.addEventListener('change', editLive));
document.querySelectorAll('#proj-open').forEach((c) => c.addEventListener('change', editLive));
document.querySelectorAll('#proj-idea').forEach((t) => t.addEventListener('input', () => { HT.live = readForm(); dash.draw('projstate'); }));
document.querySelectorAll('#proj-detect').forEach((b) => b.addEventListener('click', () => {
  const found = HT.detect(ideaBox() ? ideaBox().value : '');
  for (const c of catBoxes()) c.checked = found.includes(c.dataset.cat);
  editLive();
}));
document.querySelectorAll('#proj-save').forEach((b) => b.addEventListener('click', async () => {
  const p = readForm();
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  HT.live = null;
  await db.doc(`data/users/${await user.id()}/project`).set({ idea: p.idea, categories: p.categories.join(','), open: p.open, at: new Date().toISOString() });
  document.querySelectorAll('#proj-saved').forEach((x) => { x.hidden = false; setTimeout(() => { x.hidden = true; }, 1600); });
}));

let projShown = false;
dash.onData(() => {
  if (HT.live) return; // don't overwrite edits in progress
  const saved = HT.savedProject();
  if (!projShown || saved) { showProject(saved || HT.EMPTY); projShown = true; }
});

dash.draw('projstate', (s) => {
  const saved = HT.savedProject();
  const names = HT.project().categories.map((c) => HT.CAT_LABEL[c] || c).join(', ');
  if (HT.live) s.textContent = `${names || 'no categories picked'} · not saved yet`;
  else s.textContent = saved && names ? names : 'Optional · pick what you build to see matching events';
});

// ---------- Calendar ----------
const now0 = new Date();
HT.cal = { y: now0.getFullYear(), m: now0.getMonth(), view: 'event', scopes: new Set(['offline', 'online-india', 'online-intl']) };
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const scopeOf = (r) => r.scope || (r.mode === 'online' ? 'online-intl' : 'offline');
const SCOPE_TEXT = { offline: 'In person, India', 'online-india': 'Online, India', 'online-intl': 'Online, international' };

function placements(r) {
  const out = [];
  const local = (s) => { const d = new Date(s); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  if (HT.cal.view === 'deadline') { if (r.deadline) out.push({ date: local(r.deadline), label: 'apply by' }); return out; }
  if (r.start && r.end) {
    const s = local(r.start), e = local(r.end);
    const days = Math.round((e - s) / HT.DAY);
    if (days < 0) out.push({ date: e, label: '' });
    else if (days <= 3) for (let i = 0; i <= days; i++) out.push({ date: new Date(s.getFullYear(), s.getMonth(), s.getDate() + i), label: days ? `day ${i + 1}` : '' });
    else { out.push({ date: s, label: 'starts' }); out.push({ date: e, label: 'ends' }); }
  } else if (r.end) out.push({ date: local(r.end), label: 'ends' });
  else if (r.deadline) out.push({ date: local(r.deadline), label: 'apply by' });
  return out;
}

dash.draw('calexport', (box) => { box.replaceChildren(exportBar()); });

dash.draw('calmonth', (h) => {
  h.textContent = new Date(HT.cal.y, HT.cal.m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
});

dash.draw('cal', (grid) => {
  const rows = HT.visibleRows ? HT.visibleRows() : null;
  if (!rows) { grid.textContent = dash.data('hackathons').status === 'error' ? 'The calendar didn’t load. Reload the page to try again.' : 'Loading…'; return; }
  const st = HT.statusMap();
  const byDay = {};
  for (const r of rows) {
    const sc = scopeOf(r);
    if (!HT.cal.scopes.has(sc)) continue;
    for (const p of placements(r)) (byDay[dayKey(p.date)] ||= []).push({ r, sc, label: p.label });
  }
  const first = new Date(HT.cal.y, HT.cal.m, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday first
  const start = new Date(HT.cal.y, HT.cal.m, 1 - startOffset);
  const last = new Date(HT.cal.y, HT.cal.m + 1, 0);
  const cells = Math.ceil((startOffset + last.getDate()) / 7) * 7;
  const todayKey = dayKey(new Date());
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const narrow = window.innerWidth <= 640;
  const kids = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => { const x = document.createElement('div'); x.className = 'ht-dow'; x.textContent = d; return x; });
  for (let i = 0; i < cells; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = dayKey(d);
    const evs = (byDay[k] || []).sort((a, b) => (st[b.r.id] ? 1 : 0) - (st[a.r.id] ? 1 : 0));
    const cell = document.createElement('div');
    cell.className = 'ht-day' + (d.getMonth() !== HT.cal.m ? ' out' : '') + (k === todayKey ? ' today' : '') + (d < t0 ? ' past' : '') + (evs.length ? '' : ' empty');
    const num = document.createElement('span');
    num.className = 'ht-dnum';
    num.textContent = narrow ? d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : String(d.getDate());
    cell.append(num);
    for (const { r, sc, label } of evs) {
      const a = document.createElement(HT.isHttp(r.url) ? 'a' : 'span');
      a.className = 'ht-ev ' + sc + (st[r.id] ? ' mine' : '');
      if (a.tagName === 'A') { a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; }
      a.setAttribute('aria-label', `${r.name}, ${SCOPE_TEXT[sc]}${r.city ? ', ' + r.city : ''}${label ? ', ' + label : ''}`);
      const dot = document.createElement('span'); dot.className = 'ht-dot ' + sc;
      const t = document.createElement('span'); t.className = 't'; t.textContent = r.name;
      a.append(dot, t);
      if (label) { const s = document.createElement('small'); s.textContent = label; a.append(s); }
      cell.append(a);
    }
    kids.push(cell);
  }
  grid.replaceChildren(...kids);
});

document.querySelectorAll('[data-cal-step]').forEach((b) => b.addEventListener('click', () => {
  const step = +b.dataset.calStep;
  if (step === 0) { const n = new Date(); HT.cal.y = n.getFullYear(); HT.cal.m = n.getMonth(); }
  else { const d = new Date(HT.cal.y, HT.cal.m + step, 1); HT.cal.y = d.getFullYear(); HT.cal.m = d.getMonth(); }
  dash.draw('calmonth'); dash.draw('cal');
}));
document.querySelectorAll('[data-calview]').forEach((b) => b.addEventListener('click', () => {
  HT.cal.view = b.dataset.calview;
  document.querySelectorAll('[data-calview]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  dash.draw('cal');
}));
document.querySelectorAll('[data-scope]').forEach((c) => c.addEventListener('change', () => {
  if (c.checked) HT.cal.scopes.add(c.dataset.scope); else HT.cal.scopes.delete(c.dataset.scope);
  dash.draw('cal');
}));
window.addEventListener('resize', (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => dash.draw('cal'), 200); }; })());

// ---------- Load the events ----------
(async () => {
  try {
    const res = await fetch('hackathons.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    const rows = await res.json();
    const meta = await fetch('meta.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    window.HR_LOADED(rows, meta);
  } catch {
    window.HR_FAILED();
  }
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
