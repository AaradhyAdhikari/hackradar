// HackRadar accounts: sign in with an emailed link (or Google) so your statuses, the dates you
// added, your project and the events you track are the same on every device. Browsing needs no
// account; the sign-in box only comes up when you save something. Uses Supabase Auth and one
// row per person in a Supabase table (see supabase/schema.sql), over plain fetch: no packages.
// Switched off (and invisible) until the site has SUPABASE_URL and SUPABASE_ANON_KEY (api/config.js).
(function () {
  'use strict';
  const get = (k, f) => { try { return JSON.parse(localStorage.getItem('hackradar.' + k)) ?? f; } catch { return f; } };
  const put = (k, v) => { try { if (v == null) localStorage.removeItem('hackradar.' + k); else localStorage.setItem('hackradar.' + k, JSON.stringify(v)); } catch { /* private mode */ } };

  // ---------- Coming back from the emailed link or Google: the session is in the address ----------
  // Read it before anything else looks at the hash, and take it out of the address bar.
  let arrived = null, arrivalError = '';
  (function readReturn() {
    const h = new URLSearchParams(location.hash.slice(1));
    const q = new URLSearchParams(location.search);
    if (h.get('access_token') && h.get('refresh_token')) {
      arrived = { access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_at: Number(h.get('expires_at')) || Math.floor(Date.now() / 1000) + (Number(h.get('expires_in')) || 3600) };
    }
    const err = h.get('error_description') || q.get('error_description');
    if (err) arrivalError = err.replace(/\+/g, ' ');
    if (arrived || err) history.replaceState(null, '', location.pathname);
  })();

  let cfg = null;              // { url, key, google }
  let session = get('auth', null); // { access_token, refresh_token, expires_at, user: { id, email } }
  let state = '';              // what the account bar says: '', 'syncing', 'synced', or an error
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- Supabase over fetch ----------
  async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
    let res;
    try {
      res = await fetch(cfg.url + path, {
        method, body: body == null ? undefined : JSON.stringify(body),
        headers: { apikey: cfg.key, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers },
      });
    } catch { throw new Error('You’re offline. Try again when you’re connected.'); }
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) {
      const e = new Error((data && (data.msg || data.error_description || data.message)) || 'Sign-in isn’t working right now. Try again in a minute.');
      e.status = res.status; throw e;
    }
    return data;
  }
  const keep = (s) => { session = s; put('auth', s); };
  function fromToken(t, user) {
    return { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at || Math.floor(Date.now() / 1000) + (t.expires_in || 3600), user: { id: user.id, email: user.email || '' } };
  }
  // A fresh access token, renewing it a minute before it runs out.
  async function token() {
    if (!session) throw new Error('Not signed in.');
    if (session.expires_at * 1000 - 60000 > Date.now()) return session.access_token;
    try {
      const t = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } });
      keep(fromToken(t, t.user || session.user));
      return session.access_token;
    } catch (e) {
      if (e.status === 400 || e.status === 401) { signedOut(false); throw new Error('Your sign-in ran out. Sign in again to keep syncing.'); }
      throw e;
    }
  }

  // ---------- Sync: merge this device and the account, then save both ----------
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let running = null, again = false;
  async function syncNow() {
    const t = await token();
    const uid = session.user.id;
    const rows = await call(`/rest/v1/user_data?select=data&user_id=eq.${encodeURIComponent(uid)}`, { token: t });
    const remote = (rows && rows[0] && rows[0].data) || null;
    const local = window.HR_STORE.snapshot();
    // The first time this device signs in to this account, what it saved is added to the account.
    const merged = window.HRLogic.merge(local, remote || {});
    if (!same(merged, local)) window.HR_STORE.replace(merged);
    if (!remote || !same(merged, window.HRLogic.merge(remote, {}))) {
      await call('/rest/v1/user_data?on_conflict=user_id', {
        method: 'POST', token: t, headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { user_id: uid, data: merged, updated_at: new Date().toISOString() },
      });
    }
    put('syncedUser', uid);
  }
  async function sync() {
    if (!cfg || !session) return;
    if (running) { again = true; return running; }
    state = 'syncing'; drawBar();
    running = (async () => {
      try {
        do { again = false; await syncNow(); } while (again);
        state = 'synced';
      } catch (e) { state = e.message; }
      running = null; drawBar();
    })();
    return running;
  }
  let soon;
  const syncSoon = () => { clearTimeout(soon); soon = setTimeout(sync, 800); };

  // ---------- Signing in and out ----------
  async function sendLink(email) {
    await call(`/auth/v1/otp?redirect_to=${encodeURIComponent(location.origin + '/')}`, { method: 'POST', body: { email, create_user: true } });
  }
  function google() {
    location.href = `${cfg.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(location.origin + '/')}`;
  }
  async function finishArrival() {
    const user = await call('/auth/v1/user', { token: arrived.access_token });
    keep(fromToken(arrived, user));
    arrived = null;
    note = 'Signed in. Statuses saved on this device were added to your account.';
    await sync();
  }
  // tellServer: false when the session already ran out.
  function signedOut(tellServer = true) {
    const t = session && session.access_token;
    if (tellServer && t) call('/auth/v1/logout', { method: 'POST', token: t }).catch(() => {});
    keep(null); put('syncedUser', null);
    // What this device showed came from the account: take it off, in case others use this device.
    window.HR_STORE.clear();
    state = ''; drawBar();
  }

  // ---------- The account bar in the header ----------
  let note = '';
  function drawBar() {
    const bar = document.getElementById('account');
    if (!bar) return;
    bar.hidden = !cfg;
    if (!cfg) return;
    const kids = [];
    if (session) {
      const who = el('span', 'ht-acct-who', session.user.email || 'Signed in');
      who.title = 'Signed in: your statuses sync across your devices';
      const st = el('span', 'ht-acct-st' + (state && !['syncing', 'synced'].includes(state) ? ' bad' : ''),
        state === 'syncing' ? 'Syncing…' : state === 'synced' ? 'Synced' : state);
      st.setAttribute('role', 'status');
      let armed;
      const out = el('button', 'ht-acct-btn', 'Sign out'); out.type = 'button';
      out.addEventListener('click', () => {
        if (armed) { clearTimeout(armed); signedOut(); note = 'Signed out. Your statuses are kept in your account, not on this device.'; drawBar(); return; }
        out.textContent = 'Sure? Tap again'; armed = setTimeout(() => { armed = null; out.textContent = 'Sign out'; }, 4000);
      });
      let armed2;
      const del = el('button', 'ht-acct-btn quiet', 'Delete my data'); del.type = 'button';
      del.title = 'Removes everything saved in your account, then signs you out';
      del.addEventListener('click', async () => {
        if (!armed2) { del.textContent = 'Delete everything? Tap again'; armed2 = setTimeout(() => { armed2 = null; del.textContent = 'Delete my data'; }, 4000); return; }
        clearTimeout(armed2);
        try {
          await call(`/rest/v1/user_data?user_id=eq.${encodeURIComponent(session.user.id)}`, { method: 'DELETE', token: await token() });
          signedOut(); note = 'Deleted what your account had saved, and signed out.';
        } catch (e) { note = e.message; }
        drawBar();
      });
      kids.push(who, st, out, del);
    } else {
      const b = el('button', 'ht-acct-btn', 'Sign in to sync'); b.type = 'button';
      b.addEventListener('click', () => openBox(false));
      kids.push(b);
    }
    if (note) { const n = el('span', 'ht-acct-note', note); n.setAttribute('role', 'status'); kids.push(n); }
    bar.replaceChildren(...kids);
  }

  // ---------- The sign-in box ----------
  function openBox(fromSave) {
    const dlg = document.getElementById('signin');
    if (!dlg || !cfg) return;
    const body = el('div', 'ht-dlg-b');
    const close = el('button', 'ht-x ht-dlg-x', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dlg.close());
    body.append(close, el('h2', 'ht-h2', fromSave ? 'Saved on this device' : 'Sign in to sync'));
    body.append(el('p', 'ht-meta', (fromSave ? 'Sign in to keep your statuses and dates on every device you use. ' : 'Your statuses, the dates you add and your project, the same on every device. ')
      + 'What this device has saved so far is added to your account. Browsing never needs an account.'));
    const form = el('form', 'ht-dlg-form');
    const email = el('input', 'ht-input'); email.type = 'email'; email.required = true; email.autocomplete = 'email'; email.placeholder = 'you@example.com'; email.setAttribute('aria-label', 'Email');
    const go = el('button', 'ht-btn primary', 'Email me a sign-in link'); go.type = 'submit';
    const msg = el('p', 'ht-err'); msg.setAttribute('role', 'status');
    form.append(email, go);
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); go.disabled = true; msg.className = 'ht-err'; msg.textContent = '';
      try {
        await sendLink(email.value.trim());
        msg.className = 'ht-ok'; msg.textContent = `Check your email (${email.value.trim()}) and open the link. It signs you in on whichever device you open it.`;
      } catch (err) { msg.textContent = err.message; }
      go.disabled = false;
    });
    body.append(form);
    if (cfg.google) {
      const g = el('button', 'ht-btn', 'Continue with Google'); g.type = 'button';
      g.addEventListener('click', google);
      body.append(el('div', 'ht-dlg-or', 'or'), g);
    }
    body.append(msg);
    if (fromSave) {
      const later = el('button', 'ht-btn quiet', 'Not now'); later.type = 'button';
      later.addEventListener('click', () => dlg.close());
      body.append(later);
    }
    body.append(el('p', 'ht-meta', 'We keep your email and what you save, nothing else. Signing out takes it off this device.'));
    dlg.replaceChildren(body);
    if (!dlg.open) dlg.showModal();
    email.focus();
  }
  // Ask once per visit, the first time something is saved while signed out.
  function askOnSave() {
    if (!cfg || session) return;
    try { if (sessionStorage.getItem('hackradar.asked')) return; sessionStorage.setItem('hackradar.asked', '1'); } catch { /* private mode */ }
    openBox(true);
  }

  // ---------- Start ----------
  (async () => {
    try {
      const c = await (await fetch('/api/config')).json();
      if (c && /^https:\/\//.test(c.supabaseUrl) && c.supabaseAnonKey) cfg = { url: c.supabaseUrl.replace(/\/+$/, ''), key: c.supabaseAnonKey, google: false };
    } catch { cfg = null; }
    if (!cfg) { if (arrivalError) console.warn(arrivalError); return; }
    window.HR_STORE.onSave(() => { if (session) syncSoon(); else askOnSave(); });
    drawBar();
    call('/auth/v1/settings').then((s) => { cfg.google = !!(s && s.external && s.external.google); }).catch(() => {});
    if (arrivalError) { note = 'Sign-in didn’t work: ' + arrivalError; drawBar(); }
    if (arrived) { try { await finishArrival(); } catch (e) { note = e.message; } drawBar(); return; }
    if (session) sync();
  })();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && session) sync(); });
  setInterval(() => { if (!document.hidden && session) sync(); }, 120000);
  window.addEventListener('storage', (e) => { if (e.key === 'hackradar.auth') { session = get('auth', null); drawBar(); } });
})();
