// HackRadar: small pieces of the page that need no page: how dates, prizes, round names and
// entry rules are written, calendar files, and how two copies of your statuses are merged.
// Loaded before app.js (window.HRLogic); the tests load it too (logic.test.mjs).
(function (root) {
  'use strict';
  const DAY = 86400000;

  // A full time, or just a day ('2027-01-05', the organiser's own day).
  function timeOf(x, endOfDay) {
    if (!x) return NaN;
    if (x.length !== 10) return Date.parse(x);
    const [y, m, d] = x.split('-').map(Number);
    return +(endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d));
  }
  const fmtDay = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

  // ---------- Event dates: "25 Dec – 4 Jan" ----------
  // The listing's start, else the first stage of the event itself (rounds, submissions; not
  // registration or results), else the day the listing opened.
  function eventSpan(r) {
    const stages = (r.stages || []).filter((x) => x.k !== 'reg' && x.k !== 'result');
    let start = timeOf(r.start);
    if (!Number.isFinite(start)) {
      const firsts = stages.map((x) => timeOf(x.s || x.e)).filter(Number.isFinite);
      if (firsts.length) start = Math.min(...firsts);
      else if (r.opens) start = timeOf(r.opens);
    }
    let end = timeOf(r.end);
    if (!Number.isFinite(end)) {
      const lasts = stages.map((x) => timeOf(x.e || x.s, true)).filter(Number.isFinite);
      if (lasts.length) end = Math.max(...lasts);
    }
    if (Number.isFinite(start) && Number.isFinite(end) && start > end) start = NaN;
    return { start, end };
  }
  function dateRange(r) {
    const { start, end } = eventSpan(r);
    const s = Number.isFinite(start), e = Number.isFinite(end);
    if (s && e) return sameDay(start, end) ? fmtDay(end) : `${fmtDay(start)} – ${fmtDay(end)}`;
    if (e) return `Till ${fmtDay(end)}`;
    if (s) return `From ${fmtDay(start)}`;
    return '';
  }

  // ---------- Prize ----------
  const prizeText = (p) => (typeof p === 'string' && p.trim() ? p.trim() : 'Not stated');

  // ---------- Round names: "Round - 1 - HackTheFuture Hackathon" -> "R1: Hackathon" ----------
  // Words that say what a stage is; they stay even when the event's name has them too.
  const GENERIC = new Set(('hackathon ideathon buildathon designathon datathon hack hacks round rounds final finale grand online offline virtual '
    + 'national international level hour hours 24hour 36hour 48hour day days submission submissions idea ideas ppt prototype pitch pitching '
    + 'demo event challenge competition contest workshop test quiz phase stage the of and edition season presentation evaluation').split(' '));
  const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '');
  const isGeneric = (w) => !w || GENERIC.has(w) || /^\d+$/.test(w);
  const tidy = (s) => s.replace(/\s*:\s*\.\s*/g, ': ').replace(/^[\s\-–—:|.,·]+|[\s\-–—:|.,·(]+$/g, '').replace(/\s+/g, ' ').trim();

  // Takes the event's name off either end of a stage name, if it says something more than the generic words.
  function dropEventName(text, eventName) {
    const own = new Set(String(eventName || '').split(/[\s\-–—:|,()'’]+/).map(norm).filter(Boolean));
    if (!own.size) return text;
    const words = text.split(/(\s+|\s*[-–—:|]\s*)/); // keep the separators
    const isWord = (i) => i % 2 === 0;
    const ownAt = (i) => own.has(norm(words[i])) || !norm(words[i]);
    const trim = (fromEnd) => {
      const idx = words.map((_, i) => i).filter(isWord);
      if (fromEnd) idx.reverse();
      const run = [];
      for (const i of idx) { if (!ownAt(i)) break; run.push(i); }
      if (!run.some((i) => !isGeneric(norm(words[i])))) return null; // only generic words: leave them
      return run;
    };
    const cut = new Set([...(trim(false) || []), ...(trim(true) || [])]);
    if (!cut.size) return text;
    const kept = tidy(words.map((w, i) => (isWord(i) && cut.has(i) ? '' : w)).join(''));
    if (kept) return kept;
    // Nothing but the event's name: keep its generic words ("HackTheFuture Hackathon" -> "Hackathon").
    return tidy(words.filter((w, i) => isWord(i) && GENERIC.has(norm(w)) && !/^\d+$/.test(norm(w))).join(' '));
  }

  function shortStage(name, eventName) {
    const n = String(name || '').replace(/\s+/g, ' ').trim();
    const m = /^round\s*[-–—:#.]?\s*(\d{1,2})\b\s*(?:[-–—:|.)]\s*)?(.*)$/i.exec(n);
    if (m) {
      let rest = tidy(m[2].replace(/^\((.*)\)$/, '$1'));
      rest = rest ? dropEventName(rest, eventName) : '';
      return rest ? `R${m[1]}: ${rest[0].toUpperCase()}${rest.slice(1)}` : `R${m[1]}`;
    }
    return dropEventName(n, eventName) || n;
  }

  // ---------- Who can enter, and the existing-project rule ----------
  const EXISTING = { allowed: 'Allowed', build: 'Build at event', idea: 'Idea only' };
  function rulesOf(r) {
    const x = r.rules || {};
    const who = [];
    if (x.team) who.push(x.team === 'Solo' ? 'Solo only' : `Team ${x.team}`);
    if (x.women) who.push('Woman member required');
    if (x.students) who.push('Students only');
    return { who, existing: EXISTING[x.existing] || 'Not stated', existingKey: EXISTING[x.existing] ? x.existing : '' };
  }

  // ---------- Calendar entries for an event ----------
  // stages: the event's stages as the page lists them ({ n, k, s, e }). Forms (registration and
  // submissions) are entered as their deadline only; everything else from its start to its end.
  function calItems(r, stages) {
    const out = [];
    const details = [r.url ? `Event page: ${r.url}` : '', 'From HackRadar. Check the event page: organisers move dates.'].filter(Boolean).join('\n');
    const where = r.mode === 'online' ? 'Online' : [r.city, r.country].filter(Boolean).join(', ');
    stages.forEach((x, i) => {
      const form = x.k === 'reg' || x.k === 'submit';
      const title = `${shortStage(x.n, r.name)} · ${r.name}`;
      const base = { uid: `${r.id}-${i}-${x.k}@hackradar`, title, details, location: where, url: r.url || '' };
      const s = form && x.e ? x.e : x.s, e = form ? '' : x.e;
      if (!s) return;
      if (s.length === 10 && (!e || e.length === 10)) {
        out.push({ ...base, allDay: true, start: s, end: e || s });
      } else {
        const a = timeOf(s), b = e ? timeOf(e, true) : NaN;
        if (!Number.isFinite(a)) return;
        // A deadline: half an hour before it, so the reminder comes in time.
        if (form) out.push({ ...base, start: a - 1800000, end: a });
        else out.push({ ...base, start: a, end: Number.isFinite(b) && b > a ? b : a + 3600000 });
      }
    });
    return out;
  }

  const pad = (n) => String(n).padStart(2, '0');
  const utc = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`; };
  const ymd = (day) => day.replace(/-/g, '');
  const nextDay = (day) => { const [y, m, d] = day.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + 1)); return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`; };
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  // Lines longer than 75 bytes go on as indented lines (RFC 5545).
  function fold(line) {
    const out = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
      const b = new TextEncoder().encode(ch).length;
      if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
      cur += ch; bytes += b;
    }
    out.push(cur);
    return out.join('\r\n ');
  }

  function ics(items, now = Date.now()) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HackRadar//Going events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:HackRadar: going'];
    for (const x of items) {
      lines.push('BEGIN:VEVENT', `UID:${x.uid}`, `DTSTAMP:${utc(now)}`);
      if (x.allDay) lines.push(`DTSTART;VALUE=DATE:${ymd(x.start)}`, `DTEND;VALUE=DATE:${nextDay(x.end)}`);
      else lines.push(`DTSTART:${utc(x.start)}`, `DTEND:${utc(x.end)}`);
      lines.push(`SUMMARY:${esc(x.title)}`);
      if (x.details) lines.push(`DESCRIPTION:${esc(x.details)}`);
      if (x.location) lines.push(`LOCATION:${esc(x.location)}`);
      if (/^https?:\/\//.test(x.url)) lines.push(`URL:${x.url}`);
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }

  function googleUrl(x) {
    const dates = x.allDay ? `${ymd(x.start)}/${nextDay(x.end)}` : `${utc(x.start)}/${utc(x.end)}`;
    const q = new URLSearchParams({ action: 'TEMPLATE', text: x.title, dates, details: x.details || '', location: x.location || '' });
    return `https://calendar.google.com/calendar/render?${q}`;
  }

  // ---------- Two copies of your saved things (this device and your account) ----------
  // { statuses: { id: status }, dates: { id: [..] }, project: {..} | null, tracked: { id: row },
  //   stamps: { 's:<id>': ms, 'd:<id>': ms, p: ms } }. For each thing, the copy changed last wins;
  // a stamp with no value means it was removed.
  function merge(a, b) {
    a = a || {}; b = b || {};
    const sa = a.stamps || {}, sb = b.stamps || {};
    const out = { statuses: {}, dates: {}, project: null, tracked: {}, stamps: {} };
    // The copy changed last; on a tie (neither has a stamp, say) the one that has something.
    const pick = (k, has) => ((sb[k] || 0) > (sa[k] || 0) ? b : (sa[k] || 0) > (sb[k] || 0) ? a : has(a) ? a : b);
    const ids = new Set([...Object.keys(a.statuses || {}), ...Object.keys(b.statuses || {}), ...Object.keys(sa), ...Object.keys(sb)]
      .map((k) => (k.startsWith('s:') ? k.slice(2) : k.startsWith('d:') || k === 'p' ? null : k)).filter(Boolean));
    for (const id of ids) {
      const k = 's:' + id, win = pick(k, (x) => (x.statuses || {})[id]);
      const s = (win.statuses || {})[id];
      if (s) {
        out.statuses[id] = s;
        const row = (win.tracked || {})[id] || (a.tracked || {})[id] || (b.tracked || {})[id];
        if (row) out.tracked[id] = row;
      }
      const t = Math.max(sa[k] || 0, sb[k] || 0); if (t) out.stamps[k] = t;
    }
    const dids = new Set([...Object.keys(a.dates || {}), ...Object.keys(b.dates || {}), ...[...Object.keys(sa), ...Object.keys(sb)].filter((k) => k.startsWith('d:')).map((k) => k.slice(2))]);
    for (const id of dids) {
      const k = 'd:' + id, win = pick(k, (x) => ((x.dates || {})[id] || []).length);
      const list = (win.dates || {})[id];
      if (list && list.length) out.dates[id] = list;
      const t = Math.max(sa[k] || 0, sb[k] || 0); if (t) out.stamps[k] = t;
    }
    const pw = pick('p', (x) => x.project);
    out.project = pw.project || null;
    if (sa.p || sb.p) out.stamps.p = Math.max(sa.p || 0, sb.p || 0);
    return out;
  }

  root.HRLogic = { DAY, timeOf, fmtDay, eventSpan, dateRange, prizeText, shortStage, rulesOf, calItems, ics, googleUrl, merge };
})(typeof window !== 'undefined' ? window : globalThis);
