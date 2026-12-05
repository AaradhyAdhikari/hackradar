import {
  TOPICS, KINDS, PLACES, STATUSES, parseLinks, topicsOf, placeOf, isFit, daysLeft, dueLabel,
  matches, sortEvents, monthGrid, shortDate, eventDates,
} from './logic.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- What this visitor keeps on this device ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`hackradar.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`hackradar.${key}`, JSON.stringify(value)); } catch { /* private mode: keep in memory */ }
  },
};

const state = {
  events: [],
  view: 'list',
  filters: { q: '', place: 'all', kind: 'all', topic: 'all' },
  topics: store.get('topics', []).filter((t) => TOPICS[t]),
  statuses: store.get('statuses', {}),
  month: null,
};

// ---------- Controls ----------
function fillControls() {
  $('#places').innerHTML = [['all', 'Everywhere'], ...Object.entries(PLACES)]
    .map(([id, label]) => `<button type="button" class="chip" data-place="${id}" aria-pressed="${id === 'all'}">${esc(label)}</button>`).join('');
  $('#kind').innerHTML = `<option value="all">All types</option>` +
    Object.entries(KINDS).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
  $('#topic').innerHTML = `<option value="all">All topics</option>` +
    Object.entries(TOPICS).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
}

function bindControls() {
  let typing;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => { state.filters.q = e.target.value.trim(); render(); }, 120);
  });
  $('#places').addEventListener('click', (e) => {
    const b = e.target.closest('[data-place]');
    if (!b) return;
    state.filters.place = b.dataset.place;
    for (const c of $('#places').children) c.setAttribute('aria-pressed', String(c === b));
    render();
  });
  $('#kind').addEventListener('change', (e) => { state.filters.kind = e.target.value; render(); });
  $('#topic').addEventListener('change', (e) => { state.filters.topic = e.target.value; render(); });
  $('#mytopics').addEventListener('click', openTopics);
  document.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) setView(b.dataset.view);
  });
  $('#view').addEventListener('click', (e) => {
    const card = e.target.closest('[data-id]');
    if (card) openDetails(card.dataset.id);
    const step = e.target.closest('[data-month]');
    if (step) { state.month = shiftMonth(state.month, Number(step.dataset.month)); render(); }
  });
  $('#view').addEventListener('keydown', (e) => {
    const card = e.target.closest('[data-id]');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetails(card.dataset.id); }
  });
  for (const d of document.querySelectorAll('dialog')) {
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // tap outside closes
  }
  $('#details').addEventListener('close', () => {
    if (location.hash.startsWith('#e=')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', openFromHash);
}

function setView(view) {
  state.view = view;
  for (const b of document.querySelectorAll('.tabs [data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === view));
  render();
}

// ---------- Rendering ----------
function visible(extra = {}) {
  return sortEvents(
    state.events.filter((e) => matches(e, { ...state.filters, topics: state.topics, statuses: state.statuses, ...extra })),
    state.topics,
  );
}

function render() {
  const all = visible();
  const fit = state.topics.length ? visible({ onlyFit: true }) : [];
  const mine = state.events.filter((e) => state.statuses[e.id] && state.statuses[e.id] !== 'skip' && matches(e, {}));
  $('#n-list').textContent = all.length;
  $('#n-fit').textContent = fit.length;
  $('#n-mine').textContent = mine.length || '';
  const fitTab = document.querySelector('[data-view="fit"]');
  fitTab.hidden = !state.topics.length;
  if (state.view === 'fit' && !state.topics.length) state.view = 'list';
  $('#mytopics').textContent = state.topics.length ? `★ Your topics (${state.topics.length})` : '☆ Your topics';

  const view = $('#view');
  if (state.view === 'calendar') view.innerHTML = calendar(all);
  else if (state.view === 'mine') view.innerHTML = myList(mine);
  else {
    const rows = (state.view === 'fit' ? fit : all).filter((e) => state.statuses[e.id] !== 'skip');
    view.innerHTML = rows.length ? `<ul class="list">${rows.map(card).join('')}</ul>` : empty();
  }
}

function card(e) {
  const d = daysLeft(e);
  const urgent = d != null && d <= 3;
  const status = state.statuses[e.id];
  const fit = isFit(e, state.topics);
  const where = placeOf(e) === 'in-person' ? (e.city || 'In person') : PLACES[placeOf(e)];
  return `<li class="card${fit ? ' fit' : ''}" data-id="${esc(e.id)}" tabindex="0">
    <div class="card-main">
      <h3>${fit ? '<span class="star" title="Good fit for your topics">★</span>' : ''}${esc(e.name)}</h3>
      <p class="meta"><span class="kind k-${esc(e.kind)}">${esc(KINDS[e.kind]?.replace(/s$/, '') || e.kind)}</span>
        <span>${esc(where)}</span>${e.prize ? `<span class="prize">${esc(e.prize)}</span>` : ''}
        ${status ? `<span class="status s-${esc(status)}">${esc(STATUSES[status])}</span>` : ''}</p>
    </div>
    <div class="due${urgent ? ' urgent' : ''}"><b>${esc(dueLabel(e))}</b><span>${esc(shortDate(e.deadline || e.end))}</span></div>
  </li>`;
}

function empty() {
  const q = state.filters.q;
  return `<div class="empty"><p>${q ? `Nothing open matches “${esc(q)}”.` : 'Nothing open matches these filters.'}</p>
    <p class="hint">Try “Everywhere” or “All topics”.</p></div>`;
}

function shiftMonth(m, by) {
  const d = new Date(m.y, m.m + by, 1);
  return { y: d.getFullYear(), m: d.getMonth() };
}

function calendar(events) {
  if (!state.month) { const n = new Date(); state.month = { y: n.getFullYear(), m: n.getMonth() }; }
  const { y, m } = state.month;
  const weeks = monthGrid(y, m, events.filter((e) => state.statuses[e.id] !== 'skip'));
  const title = new Date(y, m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const today = new Date();
  const isToday = (day) => day === today.getDate() && m === today.getMonth() && y === today.getFullYear();
  return `<div class="cal">
    <div class="cal-head"><button class="ghost" data-month="-1" aria-label="Previous month">‹</button>
      <h2>${esc(title)}</h2><button class="ghost" data-month="1" aria-label="Next month">›</button></div>
    <p class="hint">Each event sits on its application deadline.</p>
    <div class="cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('')}
    ${weeks.flat().map((c) => c ? `<div class="day${isToday(c.day) ? ' today' : ''}${c.events.length ? ' busy' : ''}">
      <span class="num">${c.day}</span>
      ${c.events.slice(0, 3).map((e) => `<button class="pill${isFit(e, state.topics) ? ' fit' : ''}" data-id="${esc(e.id)}" title="${esc(e.name)}">${esc(e.name)}</button>`).join('')}
      ${c.events.length > 3 ? `<span class="more">+${c.events.length - 3} more</span>` : ''}
    </div>` : '<div class="day blank"></div>').join('')}</div></div>`;
}

function myList(mine) {
  if (!mine.length) {
    return `<div class="empty"><p>Your list is empty.</p>
      <p class="hint">Open any event and mark it Interested or Applied. Your list stays on this device.</p></div>`;
  }
  const group = (s) => sortEvents(mine.filter((e) => state.statuses[e.id] === s));
  return ['applied', 'interested'].map((s) => {
    const rows = group(s);
    return rows.length ? `<h2 class="group">${STATUSES[s]} · ${rows.length}</h2><ul class="list">${rows.map(card).join('')}</ul>` : '';
  }).join('');
}

// ---------- Details: everything about one event, without leaving the site ----------
function openDetails(id) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  const links = parseLinks(e.links, e.url);
  const topics = topicsOf(e).map((t) => `<span class="tag${state.topics.includes(t) ? ' on' : ''}">${esc(TOPICS[t] || t)}</span>`).join('');
  const where = placeOf(e) === 'in-person'
    ? [e.city, e.country].filter(Boolean).join(', ') + (e.mode === 'hybrid' ? ' · hybrid' : ' · in person')
    : PLACES[placeOf(e)];
  const status = state.statuses[e.id] || '';
  const d = $('#details');
  d.innerHTML = `<form method="dialog" class="sheet">
    <header><h2 id="d-title">${esc(e.name)}</h2><button class="x" value="close" aria-label="Close">✕</button></header>
    ${e.org ? `<p class="org">by ${esc(e.org)}</p>` : ''}
    <dl class="facts">
      <div><dt>Deadline</dt><dd><b>${esc(dueLabel(e))}</b> ${esc(shortDate(e.deadline || e.end))}</dd></div>
      ${eventDates(e) ? `<div><dt>Event</dt><dd>${esc(eventDates(e))}</dd></div>` : ''}
      <div><dt>Where</dt><dd>${esc(where)}</dd></div>
      <div><dt>Type</dt><dd>${esc(KINDS[e.kind]?.replace(/s$/, '') || e.kind)}</dd></div>
      ${e.prize ? `<div><dt>Prize</dt><dd>${esc(e.prize)}</dd></div>` : ''}
    </dl>
    ${topics ? `<div class="tags">${topics}</div>` : ''}
    ${e.themes ? `<p class="themes">${esc(e.themes)}</p>` : ''}
    <div class="statuses" role="group" aria-label="Your status">
      ${Object.entries(STATUSES).map(([s, label]) => `<button type="button" data-status="${s}" aria-pressed="${status === s}">${label}</button>`).join('')}
    </div>
    <div class="apply">
      ${links.map((l, i) => `<a class="${i ? 'ghost' : 'primary'}" href="${esc(l.url)}" target="_blank" rel="noopener">Open on ${esc(l.source)} →</a>`).join('')}
      <button type="button" class="ghost" data-share>Share</button>
    </div>
  </form>`;
  d.querySelector('.statuses').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-status]');
    if (!b) return;
    const next = state.statuses[e.id] === b.dataset.status ? null : b.dataset.status;
    if (next) state.statuses[e.id] = next; else delete state.statuses[e.id];
    store.set('statuses', state.statuses);
    for (const x of d.querySelectorAll('[data-status]')) x.setAttribute('aria-pressed', String(x.dataset.status === next));
    render();
  });
  d.querySelector('[data-share]').addEventListener('click', async (ev) => {
    const url = `${location.origin}${location.pathname}#e=${encodeURIComponent(e.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: e.name, text: `${e.name} · ${dueLabel(e)}`, url });
      else { await navigator.clipboard.writeText(url); ev.target.textContent = 'Link copied'; }
    } catch { /* share sheet closed */ }
  });
  history.replaceState(null, '', `#e=${encodeURIComponent(e.id)}`);
  if (!d.open) d.showModal();
}

function openFromHash() {
  const m = location.hash.match(/^#e=(.+)$/);
  if (m && state.events.length) openDetails(decodeURIComponent(m[1]));
}

// ---------- Your topics (optional) ----------
function openTopics() {
  const d = $('#topics-dialog');
  const picked = new Set(state.topics);
  d.innerHTML = `<form method="dialog" class="sheet">
    <header><h2 id="t-title">Your topics</h2><button class="x" value="close" aria-label="Close">✕</button></header>
    <p class="hint">Optional. Pick what you build and HackRadar marks matching events with ★ and puts them first. Saved on this device only.</p>
    <div class="topic-grid">${Object.entries(TOPICS).map(([id, label]) =>
      `<button type="button" class="chip" data-t="${id}" aria-pressed="${picked.has(id)}">${label}</button>`).join('')}</div>
    <div class="apply"><button class="primary" value="save">Save</button><button type="button" class="ghost" data-clear>Clear all</button></div>
  </form>`;
  d.querySelector('.topic-grid').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-t]');
    if (!b) return;
    if (picked.has(b.dataset.t)) picked.delete(b.dataset.t); else picked.add(b.dataset.t);
    b.setAttribute('aria-pressed', String(picked.has(b.dataset.t)));
  });
  d.querySelector('[data-clear]').addEventListener('click', () => {
    picked.clear();
    for (const b of d.querySelectorAll('[data-t]')) b.setAttribute('aria-pressed', 'false');
  });
  d.onclose = () => {
    if (d.returnValue !== 'save') return;
    state.topics = [...picked];
    store.set('topics', state.topics);
    if (state.topics.length) setView('fit'); else render();
  };
  d.showModal();
}

// ---------- Start ----------
function ago(t) {
  const h = Math.round((Date.now() - t) / 3600000);
  if (h < 1) return 'less than an hour ago';
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

async function start() {
  fillControls();
  bindControls();
  $('#view').innerHTML = '<div class="empty"><p>Loading open events…</p></div>';
  try {
    const res = await fetch('hackathons.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    state.events = await res.json();
    const meta = await fetch('meta.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (meta?.updated) $('#updated').textContent = `Updated ${ago(Date.parse(meta.updated))}`;
  } catch {
    $('#view').innerHTML = '<div class="empty"><p>Couldn’t load the list right now.</p><p class="hint">Check your connection and reload.</p></div>';
    return;
  }
  render();
  openFromHash();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
