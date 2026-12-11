// Teams: the page's side. Loaded before app.js, which asks HRTeams for a team panel under each
// event you track. Each team you're in is kept in this browser as { <team id>: { token, member, invite } }.
(function () {
  'use strict';
  const get = (key, fallback) => { try { return JSON.parse(localStorage.getItem('hackradar.' + key)) ?? fallback; } catch { return fallback; } };
  const put = (key, value) => { try { localStorage.setItem('hackradar.' + key, JSON.stringify(value)); } catch { /* private mode */ } };
  const mine = () => get('teams', {});
  const keep = (id, x) => { const all = mine(); if (x) all[id] = { ...all[id], ...x }; else delete all[id]; put('teams', all); };

  let on = false;  // the team server has a database
  let asked = 0;   // how many times the server was asked
  let views = [];  // what the server last said about your teams

  async function api(body) {
    let res;
    try { res = await fetch('/api/team', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('You’re offline. Try again when you’re connected.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Teams aren’t working right now. Try again in a minute.');
    return data;
  }
  const typing = () => { const a = document.activeElement; return a && a.closest && a.closest('form.ht-addform, form.ht-teamform') && a.tagName !== 'BUTTON'; };

  // now: you just did something, so show it even if a form still has the cursor.
  async function refresh(now = false) {
    const teams = Object.entries(mine()).map(([id, x]) => ({ id, token: x.token }));
    if (!on || !teams.length) { if (views.length) { views = []; window.HR_CHANGED(); } return; }
    const was = JSON.stringify(views);
    const turn = ++asked;
    const { teams: got } = await api({ do: 'get', teams });
    if (turn !== asked) return; // a newer answer is on its way
    for (const t of got) if (t.gone) keep(t.id, null);
    const next = got.filter((t) => !t.gone);
    if (JSON.stringify(next) === was || (!now && typing())) return;
    views = next;
    window.HR_EXTRA(views.map((t) => t.event));
    window.HR_CHANGED();
  }
  const quietly = () => refresh().catch(() => {});

  // ---------- Small pieces ----------
  function make(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(text, cls, fn) { const b = make('button', cls, text); b.type = 'button'; b.addEventListener('click', () => fn(b)); return b; }
  // Runs something, shows its error in `err`, then shows the team as it now is.
  async function act(err, fn) {
    err.textContent = '';
    try { await fn(); await refresh(true); } catch (e) { err.textContent = e.message; }
  }
  // Things that can't be undone need a second tap.
  function sure(text, fn) {
    let armed;
    return button(text, 'ht-btn quiet', (b) => {
      if (armed) { clearTimeout(armed); armed = null; b.textContent = text; fn(); return; }
      b.textContent = 'Sure? Tap again';
      armed = setTimeout(() => { armed = null; b.textContent = text; }, 4000);
    });
  }
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const myName = () => get('name', '');

  // ---------- One team ----------
  const VOTES = [['in', 'In'], ['maybe', 'Maybe'], ['out', 'Out']];
  function teamCard(t) {
    const me = t.members.find((m) => m.id === t.me), lead = t.lead === t.me, auth = { id: t.id, token: mine()[t.id]?.token };
    const box = make('section', 'ht-team');
    box.setAttribute('aria-label', 'Team ' + t.name);
    const err = make('p', 'ht-err'); err.setAttribute('role', 'status');
    const send = (body) => act(err, () => api({ ...auth, ...body }));

    const top = make('div', 'ht-team-top');
    top.append(make('h3', '', t.name));
    const status = make('select', 'ht-status' + (t.status ? ' has' : '')); status.setAttribute('aria-label', 'Team status');
    status.append(new Option('Team status', ''), ...window.HT.STATUSES.map((s) => new Option('Team: ' + cap(s), s)));
    status.value = t.status;
    status.addEventListener('change', () => send({ do: 'status', status: status.value }));
    top.append(status); box.append(top);

    const ul = make('ul', 'ht-people');
    for (const m of t.members) {
      const li = make('li');
      li.append(make('span', '', m.name + (m.id === t.me ? ' (you)' : '')), make('b', 'v-' + (m.vote || 'none'), m.vote ? cap(m.vote) : 'No answer yet'));
      if (lead && m.id !== t.me) {
        const x = sure('×', () => send({ do: 'remove', member: m.id })); x.className = 'ht-x'; x.setAttribute('aria-label', `Remove ${m.name}`);
        li.append(x);
      }
      ul.append(li);
    }
    box.append(ul);

    const row = make('div', 'ht-row');
    const seg = make('div', 'ht-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Are you in?');
    for (const [v, label] of VOTES) {
      const b = button(label, '', () => send({ do: 'vote', vote: me.vote === v ? '' : v }));
      b.setAttribute('aria-pressed', String(me.vote === v)); seg.append(b);
    }
    row.append(seg);
    const { invite, linkAt } = mine()[t.id] || {};
    if (invite && linkAt === t.linkAt) { // not after the lead made a new link
      const url = `${location.origin}/#join=${t.id}.${invite}`;
      const wa = make('a', 'ht-btn primary', 'Invite on WhatsApp');
      wa.href = 'https://wa.me/?text=' + encodeURIComponent(`Join my team for ${t.event.name} on HackRadar: ${url}`);
      wa.target = '_blank'; wa.rel = 'noopener noreferrer';
      row.append(wa, button('Copy link', 'ht-btn', async (b) => {
        try { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; } catch { err.textContent = url; }
        setTimeout(() => { b.textContent = 'Copy link'; }, 1600);
      }));
    }
    if (lead) row.append(sure('New link', () => act(err, async () => { const n = await api({ ...auth, do: 'reset' }); keep(t.id, { invite: n.invite, linkAt: n.linkAt }); })));
    row.append(sure('Leave', () => act(err, async () => { await api({ ...auth, do: 'leave' }); keep(t.id, null); })));
    if (lead) row.append(sure('Delete team', () => act(err, async () => { await api({ ...auth, do: 'delete' }); keep(t.id, null); })));
    box.append(row, err);
    return box;
  }

  function teamForm(r) {
    const form = make('form', 'ht-teamform');
    const me = make('input', 'ht-input'); me.placeholder = 'Your name'; me.maxLength = 30; me.required = true; me.value = myName(); me.setAttribute('aria-label', 'Your name');
    const name = make('input', 'ht-input'); name.placeholder = 'Team name'; name.maxLength = 60; name.required = true; name.setAttribute('aria-label', 'Team name');
    const go = make('button', 'ht-btn primary', 'Make team'); go.type = 'submit';
    const err = make('p', 'ht-err'); err.setAttribute('role', 'status');
    form.append(me, name, go, err);
    form.addEventListener('submit', (e) => {
      e.preventDefault(); go.disabled = true;
      act(err, async () => {
        put('name', me.value.trim());
        const { id, kind, name: n, url, org, mode, scope, city, sources, deadline, start, end, stages } = r;
        const t = await api({ do: 'create', name: name.value, me: me.value, event: { id, kind, name: n, url, org, mode, scope, city, sources, deadline, start, end, stages } });
        keep(t.id, { token: t.token, member: t.member, invite: t.invite, linkAt: t.linkAt });
      }).finally(() => { go.disabled = false; });
    });
    return form;
  }

  // ---------- The invite link ----------
  function readLink() {
    const m = /^#join=([\w-]{6,60})\.([\w-]{10,60})$/.exec(location.hash);
    if (!m) return null;
    history.replaceState(null, '', location.pathname); // keep the invite out of the address bar
    return { id: m[1], invite: m[2] };
  }
  async function showJoin({ id, invite }) {
    const box = document.getElementById('join');
    const close = () => { box.hidden = true; box.replaceChildren(); };
    box.hidden = false;
    box.replaceChildren(make('p', '', 'Opening your invite…'));
    const row = make('div', 'ht-row');
    try {
      if (!on) throw new Error('Teams aren’t switched on yet.');
      const t = await api({ do: 'peek', id, invite });
      if (mine()[id]) { keep(id, { invite, linkAt: t.linkAt }); close(); window.HT.showTab('tracker'); return; }
      const form = make('form', 'ht-teamform');
      const me = make('input', 'ht-input'); me.placeholder = 'Your name'; me.maxLength = 30; me.required = true; me.value = myName(); me.setAttribute('aria-label', 'Your name');
      const go = make('button', 'ht-btn primary', 'Join'); go.type = 'submit';
      const err = make('p', 'ht-err'); err.setAttribute('role', 'status');
      form.append(me, go, button('Not now', 'ht-btn', close), err);
      form.addEventListener('submit', (e) => {
        e.preventDefault(); go.disabled = true;
        act(err, async () => {
          put('name', me.value.trim());
          const j = await api({ do: 'join', id, invite, me: me.value });
          keep(id, { token: j.token, member: j.member, invite, linkAt: j.linkAt });
          window.HR_EXTRA([j.event]);
          if (!window.HT.statusMap()[j.event.id]) await window.saveStatus(j.event.id, 'interested');
          close();
          window.HT.showTab('tracker');
        }).finally(() => { go.disabled = false; });
      });
      box.replaceChildren(make('h2', 'ht-h2', `Join “${t.name}”`), make('p', 'ht-meta', `A team for ${t.event}. ${t.members === 1 ? '1 person' : t.members + ' people'} so far. Your teammates will see the name you type.`), form);
      me.focus();
    } catch (e) {
      row.append(button('Close', 'ht-btn', close));
      box.replaceChildren(make('p', 'ht-err', e.message), row);
    }
  }

  // ---------- For app.js ----------
  const of = (eventId) => views.filter((t) => t.event.id === eventId);
  const tokenOf = (id) => ({ id, token: mine()[id]?.token });
  window.HRTeams = {
    of,
    datesOf: (eventId) => of(eventId).flatMap((t) => t.dates.map((d) => ({ ...d, team: t.id }))),
    addDate: async (teamId, date) => { await api({ ...tokenOf(teamId), do: 'date', date }); await refresh(true); },
    removeDate: async (teamId, date) => { await api({ ...tokenOf(teamId), do: 'undate', date }); await refresh(true); },
    panel(r) {
      if (!on) return null;
      const box = make('div', 'ht-teams');
      const teams = of(r.id);
      if (teams.length) { box.append(...teams.map(teamCard)); return box; }
      const b = button('Make a team for this', 'ht-btn', () => { const f = teamForm(r); b.replaceWith(f); f.querySelector(myName() ? 'input:nth-of-type(2)' : 'input').focus(); });
      box.append(b);
      return box;
    },
  };

  const link = readLink();
  (async () => {
    try { on = (await (await fetch('/api/team')).json()).on === true; } catch { on = false; }
    if (link) showJoin(link);
    if (on) { window.HR_CHANGED(); quietly(); }
  })();
  window.addEventListener('hashchange', () => { const l = readLink(); if (l) showJoin(l); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) quietly(); });
  setInterval(() => { if (!document.hidden) quietly(); }, 30000);
})();
