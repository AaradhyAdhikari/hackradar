import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  safeUrl, parseLinks, placeOf, isFit, daysLeft, dueLabel, matches, sortEvents, monthGrid, eventDates,
} from '../site/logic.js';

const NOW = Date.parse('2026-12-05T06:00:00Z');
const ev = (o) => ({
  id: 'x', name: 'Test Hack', kind: 'hackathon', scope: 'online-intl', mode: 'online',
  categories: 'ai', deadline: '2026-12-10T18:00:00Z', links: '', url: '', ...o,
});

test('only http(s) links are kept', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://unstop.com/x'), 'https://unstop.com/x');
  assert.deepEqual(parseLinks('Devpost|https://a.devpost.com/ Unstop|https://unstop.com/b Bad|javascript:x'), [
    { source: 'Devpost', url: 'https://a.devpost.com/' },
    { source: 'Unstop', url: 'https://unstop.com/b' },
  ]);
  assert.deepEqual(parseLinks('', 'https://site.dev/'), [{ source: 'Website', url: 'https://site.dev/' }]);
});

test('place: in person, online India, online worldwide', () => {
  assert.equal(placeOf(ev({ scope: 'offline', mode: 'offline' })), 'in-person');
  assert.equal(placeOf(ev({ scope: 'offline', mode: 'hybrid' })), 'in-person');
  assert.equal(placeOf(ev({ scope: 'online-india' })), 'online-india');
  assert.equal(placeOf(ev({})), 'online-intl');
});

test('a good fit shares a picked topic; no topics = nothing marked', () => {
  assert.equal(isFit(ev({ categories: 'ai,health' }), ['health']), true);
  assert.equal(isFit(ev({ categories: 'ai' }), ['agriculture']), false);
  assert.equal(isFit(ev({ categories: 'ai' }), []), false);
});

test('days left counts calendar days in the visitor\'s time zone', () => {
  const now = new Date(2026, 11, 5, 11, 0).getTime();
  const at = (d, h) => new Date(2026, 11, d, h, 0).toISOString();
  assert.equal(daysLeft(ev({ deadline: at(10, 23) }), now), 5);
  assert.equal(dueLabel(ev({ deadline: at(5, 23) }), now), 'Closes today');
  assert.equal(dueLabel(ev({ deadline: at(6, 1) }), now), 'Closes tomorrow');
  assert.equal(dueLabel(ev({ deadline: at(5, 9) }), now), 'Closed');
  assert.equal(dueLabel(ev({ deadline: null, end: null }), NOW), 'No deadline listed');
});

test('filters: closed events, place, kind, topic, search, status', () => {
  assert.equal(matches(ev({ deadline: '2026-12-01T00:00:00Z' }), {}, NOW), false);
  assert.equal(matches(ev({}), { place: 'in-person' }, NOW), false);
  assert.equal(matches(ev({}), { place: 'online-intl' }, NOW), true);
  assert.equal(matches(ev({ kind: 'workshop' }), { kind: 'hackathon' }, NOW), false);
  assert.equal(matches(ev({ categories: 'ai,web3' }), { topic: 'web3' }, NOW), true);
  assert.equal(matches(ev({ name: 'Smart Agri Challenge', city: 'Pune' }), { q: 'agri pune' }, NOW), true);
  assert.equal(matches(ev({ name: 'Smart Agri Challenge' }), { q: 'agri delhi' }, NOW), false);
  assert.equal(matches(ev({ id: 'a' }), { status: 'applied', statuses: { a: 'applied' } }, NOW), true);
  assert.equal(matches(ev({ id: 'b' }), { status: 'applied', statuses: { a: 'applied' } }, NOW), false);
  assert.equal(matches(ev({ categories: 'ai' }), { onlyFit: true, topics: ['health'] }, NOW), false);
});

test('sorted by deadline, good fits first when topics are picked', () => {
  const a = ev({ id: 'a', deadline: '2026-12-20T00:00:00Z', categories: 'health' });
  const b = ev({ id: 'b', deadline: '2026-12-08T00:00:00Z', categories: 'ai' });
  const c = ev({ id: 'c', deadline: null, end: null });
  assert.deepEqual(sortEvents([a, c, b]).map((e) => e.id), ['b', 'a', 'c']);
  assert.deepEqual(sortEvents([a, c, b], ['health']).map((e) => e.id), ['a', 'b', 'c']);
});

test('month grid starts on Monday and puts events on their deadline day', () => {
  const weeks = monthGrid(2026, 11, [ev({ deadline: '2026-12-10T06:00:00Z' })]); // December 2026
  assert.equal(weeks[0][0], null); // 1 Dec 2026 is a Tuesday
  assert.equal(weeks[0][1].day, 1);
  const tenth = weeks.flat().find((c) => c && c.day === 10);
  assert.equal(tenth.events.length, 1);
  assert.ok(weeks.every((w) => w.length === 7));
});

test('event dates read as a range', () => {
  assert.match(eventDates(ev({ start: '2026-12-14T06:00:00Z', end: '2026-12-16T06:00:00Z' })), /14 Dec – 16 Dec/);
  assert.equal(eventDates(ev({ start: null, end: null })), '');
});
