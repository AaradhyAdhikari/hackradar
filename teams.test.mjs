import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTeams, memoryStore, respond } from './teams.mjs';

const EVENT = { id: 'unstop-1', name: 'HackCrypt 2.0', url: 'https://unstop.com/hackathons/x-1', deadline: '2026-12-22T00:00:00Z', stages: [{ n: 'Final', k: 'event', s: '2027-01-22', e: '' }] };
const setup = () => { const store = memoryStore(); const t = createTeams(store); return { store, go: (b, ip = '1.1.1.1') => t(b, ip) }; };
const make = async (go) => {
  const a = (await go({ do: 'create', name: 'Novi crew', me: 'Aaradhy', event: EVENT })).data;
  const b = (await go({ do: 'join', id: a.id, invite: a.invite, me: 'Raj' })).data;
  return { a, b };
};
const view = async (go, m) => (await go({ do: 'get', teams: [{ id: m.id, token: m.token }] })).data.teams[0];

test('make a team, share the link, join, and both see it', async () => {
  const { go } = setup();
  const { a, b } = await make(go);
  assert.equal((await go({ do: 'peek', id: a.id, invite: a.invite })).data.event, 'HackCrypt 2.0');
  for (const m of [a, b]) {
    const v = await view(go, m);
    assert.deepEqual(v.members.map((x) => x.name), ['Aaradhy', 'Raj']);
    assert.equal(v.event.stages[0].n, 'Final');
    assert.equal(v.me, m.member);
  }
  assert.equal((await view(go, a)).lead, a.member);
});

test('tokens and the token hashes never go out to teammates', async () => {
  const { go, store } = setup();
  const { a, b } = await make(go);
  const out = JSON.stringify(await view(go, b));
  assert.ok(!out.includes(a.token) && !out.includes(b.token) && !/hash/i.test(out));
  assert.ok(!JSON.stringify([...store.all.values()]).includes(a.token), 'the store holds only a hash');
});

test('nobody gets in without the right link or token', async () => {
  const { go } = setup();
  const { a, b } = await make(go);
  assert.equal((await go({ do: 'join', id: a.id, invite: 'wrongwrongwrongwrong', me: 'Eve' })).status, 403);
  assert.equal((await go({ do: 'peek', id: a.id, invite: 'x' })).status, 403);
  assert.equal((await go({ do: 'vote', id: a.id, token: b.token + 'x', vote: 'in' })).status, 403);
  const { a: other } = await make(go);
  assert.equal((await go({ do: 'vote', id: a.id, token: other.token, vote: 'in' })).status, 403, 'another team’s token');
  assert.equal((await view(go, { id: a.id, token: 'nope' })).gone, true);
});

test('votes, team status and shared dates', async () => {
  const { go } = setup();
  const { a, b } = await make(go);
  await go({ do: 'vote', id: a.id, token: b.token, vote: 'maybe' });
  await go({ do: 'status', id: a.id, token: b.token, status: 'applied' });
  const d = await go({ do: 'date', id: a.id, token: a.token, date: { n: 'Result day', k: 'result', s: '2027-01-30' } });
  let v = await view(go, a);
  assert.equal(v.members[1].vote, 'maybe');
  assert.equal(v.status, 'applied');
  assert.deepEqual(v.dates.map((x) => [x.n, x.s]), [['Result day', '2027-01-30']]);
  await go({ do: 'undate', id: a.id, token: b.token, date: d.data.date });
  assert.deepEqual((await view(go, a)).dates, []);
  assert.equal((await go({ do: 'vote', id: a.id, token: b.token, vote: 'hello' })).status, 400);
  assert.equal((await go({ do: 'status', id: a.id, token: b.token, status: '<b>' })).status, 400);
  assert.equal((await go({ do: 'date', id: a.id, token: b.token, date: { n: 'x', k: 'result', s: 'tomorrow' } })).status, 400);
});

test('only the lead removes people, makes a new link and deletes the team', async () => {
  const { go } = setup();
  const { a, b } = await make(go);
  for (const what of [{ do: 'remove', member: a.member }, { do: 'reset' }, { do: 'delete' }]) assert.equal((await go({ ...what, id: a.id, token: b.token })).status, 403);
  const fresh = (await go({ do: 'reset', id: a.id, token: a.token })).data.invite;
  assert.equal((await go({ do: 'join', id: a.id, invite: a.invite, me: 'Old link' })).status, 403);
  assert.equal((await go({ do: 'join', id: a.id, invite: fresh, me: 'New link' })).status, 200);
  await go({ do: 'remove', id: a.id, token: a.token, member: b.member });
  assert.equal((await view(go, b)).gone, true);
  assert.deepEqual((await view(go, a)).members.map((x) => x.name), ['Aaradhy', 'New link']);
  await go({ do: 'delete', id: a.id, token: a.token });
  assert.equal((await view(go, a)).gone, true);
});

test('the lead leaving passes the team on; the last one leaving ends it', async () => {
  const { go, store } = setup();
  const { a, b } = await make(go);
  await go({ do: 'leave', id: a.id, token: a.token });
  assert.equal((await view(go, b)).lead, b.member);
  await go({ do: 'leave', id: a.id, token: b.token });
  assert.ok(![...store.all.keys()].some((k) => k.startsWith('team:')));
});

test('limits: names, team size, links, and how often one address can try', async () => {
  const { go } = setup();
  assert.equal((await go({ do: 'create', name: 'x', me: '   ', event: EVENT })).status, 400);
  assert.equal((await go({ do: 'create', name: 'x', me: 'A', event: { id: 'bad id!', name: 'x' } })).status, 400);
  const t = (await go({ do: 'create', name: 'n'.repeat(500), me: 'A\u0000‮B', event: { ...EVENT, url: 'https://evil.example/x' } })).data;
  const v = await view(go, t);
  assert.ok(v.name.length <= 60);
  assert.equal(v.members[0].name, 'AB');
  assert.equal(v.event.url, '', 'only links to the sites we list are kept');
  for (let i = 0; i < 11; i++) assert.equal((await go({ do: 'join', id: t.id, invite: t.invite, me: `M${i}` }, `2.2.2.${i}`)).status, 200);
  assert.equal((await go({ do: 'join', id: t.id, invite: t.invite, me: 'one too many' }, '3.3.3.3')).status, 409);
  let last;
  for (let i = 0; i < 61; i++) last = await go({ do: 'peek', id: t.id, invite: 'x' }, '9.9.9.9');
  assert.equal(last.status, 429);
});

test('someone removed while they vote does not come back', async () => {
  const { go, store } = setup();
  const { a, b } = await make(go);
  const slow = store.cmd; // the lead's remove lands between b's check and b's write
  let once = true;
  store.cmd = async (...args) => {
    if (once && args[0] === 'HSET' && String(args[2]).startsWith('v:')) { once = false; await go({ do: 'remove', id: a.id, token: a.token, member: b.member }); }
    return slow(...args);
  };
  await go({ do: 'vote', id: a.id, token: b.token, vote: 'in' });
  assert.equal(once, false);
  assert.equal((await view(go, b)).gone, true);
  assert.deepEqual((await view(go, a)).members.map((x) => x.name), ['Aaradhy']);
});

test('a new link and a change of lead do not undo each other', async () => {
  const { go, store } = setup();
  const { a, b } = await make(go);
  const was = store.cmd; let once = true, fresh;
  store.cmd = async (...args) => {
    if (once && args[0] === 'HSET' && args[2] === 'lead') { once = false; fresh = (await go({ do: 'reset', id: a.id, token: a.token })).data; }
    return was(...args);
  };
  await go({ do: 'leave', id: a.id, token: a.token });
  assert.equal((await go({ do: 'peek', id: a.id, invite: a.invite })).status, 403, 'the old link stays dead');
  assert.equal((await go({ do: 'peek', id: a.id, invite: fresh.invite })).status, 200);
  assert.equal((await view(go, b)).lead, b.member);
});

test('one broken saved team does not hide the others; the same name twice is told apart', async () => {
  const { go } = setup();
  const { a } = await make(go);
  const r = await go({ do: 'get', teams: [{ id: '!', token: 'x' }, null, { id: a.id, token: a.token }] });
  assert.deepEqual(r.data.teams.map((t) => !!t.gone), [true, true, false]);
  await go({ do: 'join', id: a.id, invite: a.invite, me: 'raj' });
  assert.deepEqual((await view(go, a)).members.map((m) => m.name), ['Aaradhy', 'Raj', 'raj 2']);
});

test('people on the same Wi-Fi with a good link are not locked out; teams per day are capped', async () => {
  const { go, store } = setup();
  const { a } = await make(go);
  for (let i = 0; i < 80; i++) assert.equal((await go({ do: 'peek', id: a.id, invite: a.invite }, '7.7.7.7')).status, 200);
  for (let i = 0; i < 61; i++) await go({ do: 'peek', id: a.id, invite: 'x' }, '2001:db8:1:2::' + i.toString(16));
  assert.equal((await go({ do: 'peek', id: a.id, invite: 'x' }, '2001:db8:1:2:aaaa::1')).status, 429, 'one IPv6 home is one address');
  assert.equal((await go({ do: 'peek', id: a.id, invite: a.invite }, '2001:db8:1:3::1')).status, 200);
  for (const k of [...store.all.keys()].filter((k) => k.startsWith('made:'))) store.all.set(k, 500);
  assert.equal((await go({ do: 'create', name: 'x', me: 'y', event: EVENT }, '8.8.8.8')).status, 429);
});

test('requests: only from our own page, only JSON, not too big; off without a database', async () => {
  const req = (body, headers = {}) => new Request('https://hackradar-in.vercel.app/api/team', { method: 'POST', body, headers: { 'content-type': 'application/json', origin: 'https://hackradar-in.vercel.app', host: 'hackradar-in.vercel.app', ...headers } });
  const store = memoryStore();
  const body = JSON.stringify({ do: 'get', teams: [] });
  assert.equal((await respond(req(body), store)).status, 200);
  assert.equal((await respond(req(body, { origin: 'https://evil.example' }), store)).status, 403);
  assert.equal((await respond(req(body, { 'content-type': 'text/plain' }), store)).status, 415);
  assert.equal((await respond(req('x'.repeat(20000)), store)).status, 413);
  assert.equal((await respond(req('{'), store)).status, 400);
  assert.equal((await respond(req('null'), store)).status, 400);
  assert.equal((await respond(req(body), null)).status, 503);
  assert.deepEqual(await (await respond(new Request('https://x/api/team'), null)).json(), { on: false });
});
