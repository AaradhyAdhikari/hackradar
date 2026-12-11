// Teams: a few people tracking one hackathon together. No sign-up: whoever has the invite link joins.
// The site's api/team.js runs this with a Redis database; tests and the local preview use memory.
//
// One Redis hash per team, `team:<id>`: info (name and event), lead, invite (its hash), linkAt, status,
// `m:<member>` per person, `v:<member>` their vote and `d:<date>` per shared date. Everyone writes only
// their own field, so two people never overwrite each other and a late vote never brings back someone removed.
// Each member's browser holds a secret token; only its hash is stored.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const MAX_MEMBERS = 12, MAX_DATES = 20, MAX_BODY = 12000, KEEP_DAYS = 400;
// Per hour from one address, and new teams a day in all: the database is a free one.
const WRONG_LINKS = 60, NEW_TEAMS = 30, LOOKS = 1500, TEAMS_A_DAY = 500;
const VOTES = ['in', 'maybe', 'out', ''];
const STATUSES = ['interested', 'applied', 'shortlisted', 'rejected', 'going', ''];
const KINDS = ['reg', 'submit', 'problem', 'shortlist', 'event', 'result', 'other'];
const SITES = /^https:\/\/([\w-]+\.)*(unstop\.com|devfolio\.co|devpost\.com|mlh\.com|mlh\.io)\//i;

class Refuse extends Error { constructor(status, message) { super(message); this.status = status; } }
const hash = (s) => createHash('sha256').update(String(s)).digest('hex');
const same = (secret, h) => typeof secret === 'string' && typeof h === 'string' && h.length === 64 && timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(h));
const random = (n) => randomBytes(n).toString('base64url');

// ---------- What people may send ----------
const text = (x, max) => (typeof x === 'string' ? x : '').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
const need = (x, max, what) => { const t = text(x, max); if (!t) throw new Refuse(400, `${what} is missing.`); return t; };
const ID = /^[\w-]{6,60}$/;
const idOf = (x) => { if (typeof x !== 'string' || !ID.test(x)) throw new Refuse(400, 'That isn’t a team.'); return x; };
const pick = (x, list, what) => { if (!list.includes(x)) throw new Refuse(400, `That isn’t a ${what}.`); return x; };
const when = (x) => (typeof x === 'string' && /^\d{4}-\d\d-\d\d(T[\d:.]+Z)?$/.test(x) && Number.isFinite(Date.parse(x)) ? x : '');
const dateOf = (d) => {
  const out = { n: need(d?.n, 60, 'The name of the date'), k: pick(d?.k, KINDS, 'kind of date'), s: when(d?.s) };
  if (!out.s) throw new Refuse(400, 'That isn’t a date.');
  return out;
};
function eventOf(e) {
  if (!e || typeof e !== 'object') throw new Refuse(400, 'Which event?');
  return {
    id: idOf(e.id), name: need(e.name, 140, 'The event’s name'), org: text(e.org, 100),
    url: typeof e.url === 'string' && e.url.length < 300 && SITES.test(e.url) ? e.url : '',
    kind: ['hackathon', 'ideathon', 'workshop'].includes(e.kind) ? e.kind : 'hackathon',
    mode: ['online', 'offline', 'hybrid'].includes(e.mode) ? e.mode : 'online',
    scope: ['offline', 'online-india', 'online-intl'].includes(e.scope) ? e.scope : 'online-intl',
    city: text(e.city, 60), sources: text(e.sources, 60),
    deadline: when(e.deadline) || null, start: when(e.start) || null, end: when(e.end) || null,
    stages: (Array.isArray(e.stages) ? e.stages : []).slice(0, 14).map((s) => ({ n: text(s?.n, 90), k: KINDS.includes(s?.k) ? s.k : 'other', s: when(s?.s), e: when(s?.e) })).filter((s) => s.n && s.s),
  };
}

// ---------- The database ----------
// A store is one function: cmd('HSET', key, field, value…). Redis over HTTPS (Upstash), or memory.
export function redisStore(url, token) {
  const cmd = async (...args) => {
    const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(args), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`database ${r.status}`);
    return (await r.json()).result;
  };
  return { cmd };
}
export function memoryStore() {
  const all = new Map();
  const h = (k) => { if (!all.has(k)) all.set(k, {}); return all.get(k); };
  const run = {
    HSET: (k, ...fv) => { for (let i = 0; i < fv.length; i += 2) h(k)[fv[i]] = String(fv[i + 1]); },
    HGETALL: (k) => Object.entries(all.get(k) || {}).flat(),
    HDEL: (k, ...f) => { for (const x of f) if (all.has(k)) delete all.get(k)[x]; },
    DEL: (k) => all.delete(k),
    GET: (k) => all.get(k) ?? null,
    INCR: (k) => { const n = (all.get(k) || 0) + 1; all.set(k, n); return n; },
    EXPIRE: () => 1,
  };
  return { all, cmd: async (name, ...args) => run[name](...args) };
}

// ---------- Teams ----------
export function createTeams(store, now = Date.now) {
  const key = (id) => `team:${id}`;
  async function load(id) {
    const flat = await store.cmd('HGETALL', key(idOf(id))) || [];
    const f = Array.isArray(flat) ? Object.fromEntries(Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]])) : flat;
    if (!f.info) return null;
    const list = (p) => Object.entries(f).filter(([k]) => k.startsWith(p)).map(([k, v]) => ({ ...JSON.parse(v), id: k.slice(p.length) })).sort((a, b) => a.at - b.at);
    const members = list('m:').map((m) => ({ ...m, vote: f[`v:${m.id}`] || '' }));
    return { id, info: JSON.parse(f.info), lead: f.lead, invite: f.invite, linkAt: Number(f.linkAt) || 0, status: f.status || '', members, dates: list('d:') };
  }
  const set = async (id, ...fv) => { await store.cmd('HSET', key(id), ...fv); await store.cmd('EXPIRE', key(id), KEEP_DAYS * 86400); };
  const meIn = (t, token) => (t && typeof token === 'string' ? t.members.find((m) => same(token, m.hash)) : null);
  const leadOf = (t) => (t.members.find((m) => m.id === t.lead) || t.members[0])?.id;
  async function asMember(b) {
    const t = await load(b.id), me = meIn(t, b.token);
    if (!me) throw new Refuse(403, 'You’re not in this team any more.');
    return { t, me };
  }
  async function asLead(b) {
    const x = await asMember(b);
    if (leadOf(x.t) !== x.me.id) throw new Refuse(403, 'Only the person who made the team can do that.');
    return x;
  }
  async function invited(b) {
    const t = await load(b.id);
    if (!t || !same(b.invite, t.invite)) throw new Refuse(403, 'This invite link doesn’t work any more. Ask for a new one.');
    return t;
  }
  async function addMember(id, name) {
    const token = random(24), member = random(9);
    await set(id, `m:${member}`, JSON.stringify({ name, hash: hash(token), at: now() }));
    return { id, member, token };
  }
  const shown = (t, me) => ({
    id: t.id, name: t.info.name, event: t.info.event, status: t.status, me: me.id, lead: leadOf(t), linkAt: t.linkAt,
    members: t.members.map(({ id, name, vote }) => ({ id, name, vote })),
    dates: t.dates.map(({ id, n, k, s, by }) => ({ id, n, k, s, by })),
  });

  const actions = {
    async create(b) {
      const me = need(b.me, 30, 'Your name'), name = need(b.name, 60, 'The team’s name'), event = eventOf(b.event);
      const id = random(9), invite = random(16), linkAt = now();
      const m = await addMember(id, me);
      await set(id, 'info', JSON.stringify({ name, event }), 'lead', m.member, 'invite', hash(invite), 'linkAt', linkAt);
      return { ...m, invite, linkAt };
    },
    async peek(b) {
      const t = await invited(b);
      return { name: t.info.name, event: t.info.event.name, members: t.members.length, linkAt: t.linkAt };
    },
    async join(b) {
      const me = need(b.me, 30, 'Your name');
      const t = await invited(b);
      if (t.members.length >= MAX_MEMBERS) throw new Refuse(409, `This team is full (${MAX_MEMBERS} people).`);
      const taken = new Set(t.members.map((m) => m.name.toLowerCase()));
      let name = me;
      for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${me} ${i}`;
      return { ...await addMember(t.id, name), event: t.info.event, linkAt: t.linkAt };
    },
    async get(b) {
      const asked = (Array.isArray(b.teams) ? b.teams : []).slice(0, 10);
      return { teams: await Promise.all(asked.map(async (x) => {
        if (typeof x?.id !== 'string' || !ID.test(x.id)) return { id: x?.id, gone: true };
        const t = await load(x.id), me = meIn(t, x.token);
        return me ? shown(t, me) : { id: x.id, gone: true };
      })) };
    },
    async vote(b) {
      pick(b.vote, VOTES, 'vote');
      const { t, me } = await asMember(b);
      await set(t.id, `v:${me.id}`, b.vote);
    },
    async status(b) {
      pick(b.status, STATUSES, 'status');
      const { t } = await asMember(b);
      await set(t.id, 'status', b.status);
    },
    async date(b) {
      const d = dateOf(b.date);
      const { t, me } = await asMember(b);
      if (t.dates.length >= MAX_DATES) throw new Refuse(409, 'That’s enough dates for one event.');
      const id = random(6);
      await set(t.id, `d:${id}`, JSON.stringify({ ...d, by: me.name, at: now() }));
      return { date: id };
    },
    async undate(b) {
      const { t } = await asMember(b);
      if (t.dates.some((d) => d.id === b.date)) await store.cmd('HDEL', key(t.id), `d:${b.date}`);
    },
    async leave(b) {
      const { t, me } = await asMember(b);
      const left = t.members.filter((m) => m.id !== me.id);
      if (!left.length) { await store.cmd('DEL', key(t.id)); return; }
      if (leadOf(t) === me.id) await set(t.id, 'lead', left[0].id);
      await store.cmd('HDEL', key(t.id), `m:${me.id}`, `v:${me.id}`);
    },
    async remove(b) {
      const { t, me } = await asLead(b);
      if (b.member === me.id) throw new Refuse(400, 'Use Leave for yourself.');
      if (t.members.some((m) => m.id === b.member)) await store.cmd('HDEL', key(t.id), `m:${b.member}`, `v:${b.member}`);
    },
    async reset(b) {
      const { t } = await asLead(b);
      const invite = random(16), linkAt = now();
      await set(t.id, 'invite', hash(invite), 'linkAt', linkAt);
      return { invite, linkAt };
    },
    async delete(b) { const { t } = await asLead(b); await store.cmd('DEL', key(t.id)); },
  };

  // Limits. An IPv6 home has billions of addresses, so it counts as one (its first four groups).
  const from = (ip) => {
    if (!ip.includes(':')) return hash(ip).slice(0, 16);
    const [a, z = ''] = ip.split('::'), head = a.split(':').filter(Boolean), tail = z.split(':').filter(Boolean);
    const full = ip.includes('::') ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
    return hash(full.slice(0, 4).map((g) => parseInt(g, 16) || 0).join(':')).slice(0, 16);
  };
  const busy = () => new Refuse(429, 'Too many tries. Wait an hour and try again.');
  async function count(k, seconds) {
    const n = await store.cmd('INCR', k);
    if (n === 1) await store.cmd('EXPIRE', k, seconds);
    return n;
  }
  async function limited(what, ip, run) {
    const hour = `${from(ip)}:${Math.floor(now() / 3600000)}`;
    if (what === 'create') {
      if (await count(`new:${hour}`, 3600) > NEW_TEAMS) throw busy();
      if (await count(`made:${Math.floor(now() / 86400000)}`, 86400) > TEAMS_A_DAY) throw new Refuse(429, 'A lot of teams were made today. Try again tomorrow.');
      return run();
    }
    if (what !== 'peek' && what !== 'join') {
      if (await count(`look:${hour}`, 3600) > LOOKS) throw busy();
      return run();
    }
    const k = `wrong:${hour}`; // only links that don't work count, so a whole class can join at once
    if (Number(await store.cmd('GET', k)) >= WRONG_LINKS) throw busy();
    try { return await run(); } catch (e) { if (e instanceof Refuse && e.status === 403) await count(k, 3600); throw e; }
  }

  return async (b, ip = '') => {
    try {
      const act = b && Object.hasOwn(actions, b.do) ? actions[b.do] : null;
      if (!act) return { status: 400, data: { error: 'I don’t know how to do that.' } };
      return { status: 200, data: (await limited(b.do, String(ip), () => act(b))) || {} };
    } catch (e) {
      if (e instanceof Refuse) return { status: e.status, data: { error: e.message } };
      console.error('team', b?.do, e.message);
      return { status: 500, data: { error: 'Teams aren’t working right now. Try again in a minute.' } };
    }
  };
}

// ---------- Web requests ----------
export function storeFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL, token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? redisStore(url, token) : null;
}
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function respond(request, store) {
  if (request.method === 'GET') return json(200, { on: !!store });
  if (!store) return json(503, { error: 'Teams aren’t switched on yet.' });
  const origin = request.headers.get('origin');
  let host = ''; try { host = new URL(origin).host; } catch { /* no origin */ }
  if (!host || host !== (request.headers.get('x-forwarded-host') || request.headers.get('host') || new URL(request.url).host)) return json(403, { error: 'Not from this page.' });
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) return json(415, { error: 'JSON only.' });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'Too big.' });
  let body; try { body = JSON.parse(raw); } catch { return json(400, { error: 'Not JSON.' }); }
  const ip = request.headers.get('x-real-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const { status, data } = await createTeams(store)(body, ip);
  return json(status, data);
}
