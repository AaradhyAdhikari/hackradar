// Tests for the page's site/logic.js, which runs as a plain script in the browser.
process.env.TZ = 'Asia/Kolkata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { URLSearchParams, TextEncoder };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('./site/logic.js', import.meta.url), 'utf8'), ctx);
const L = ctx.HRLogic;
const plain = (x) => JSON.parse(JSON.stringify(x));

test('writes event dates as a range', () => {
  assert.equal(L.dateRange({ start: '2026-12-25T04:30:00Z', end: '2027-01-04T12:00:00Z' }), '25 Dec – 4 Jan');
  assert.equal(L.dateRange({ start: '2027-01-04T04:30:00Z', end: '2027-01-04T12:00:00Z' }), '4 Jan');
  // No start in the listing: the first round gives it, not registration.
  assert.equal(L.dateRange({ start: null, end: '2027-01-04T12:00:00Z', stages: [
    { n: 'Registration', k: 'reg', s: '2026-11-01T00:00:00Z', e: '' },
    { n: 'Round 1', k: 'event', s: '2026-12-25', e: '' },
  ] }), '25 Dec – 4 Jan');
  assert.equal(L.dateRange({ end: '2027-01-04T12:00:00Z', opens: '2026-12-20T12:00:00Z' }), '20 Dec – 4 Jan');
  assert.equal(L.dateRange({ end: '2027-01-04T12:00:00Z' }), 'Till 4 Jan', 'start unknown');
  assert.equal(L.dateRange({ stages: [{ n: 'Final', k: 'event', s: '2027-02-01', e: '2027-02-02' }] }), '1 Feb – 2 Feb');
  assert.equal(L.dateRange({}), '');
});

test('says when no prize is listed', () => {
  assert.equal(L.prizeText(''), 'Not stated');
  assert.equal(L.prizeText(null), 'Not stated');
  assert.equal(L.prizeText(' ₹50,000 '), '₹50,000');
});

test('shortens round names', () => {
  assert.equal(L.shortStage('Round - 1 - HackTheFuture Hackathon', 'HackTheFuture Hackathon'), 'R1: Hackathon');
  assert.equal(L.shortStage('Round 2: Functional Product Development', 'HackTheFuture Hackathon'), 'R2: Functional Product Development');
  assert.equal(L.shortStage('Round 1 (Test + AI interview)', 'India AI Open 2026'), 'R1: Test + AI interview');
  assert.equal(L.shortStage('Round 1: Online 48 Hour Hackathon', 'ATLAS Hackathon 2026: Prompt to Product'), 'R1: Online 48 Hour Hackathon');
  assert.equal(L.shortStage('Round 1- Online Ideathon', "HackZ'26"), 'R1: Online Ideathon');
  assert.equal(L.shortStage('ROUND 2 – Expert Mentorship', 'Pitch Perfect 4.0'), 'R2: Expert Mentorship');
  assert.equal(L.shortStage('Round 1', 'Sherlock’D'), 'R1');
  assert.equal(L.shortStage('Project Submission – BUILDFEST 2026', 'BUILDFEST 2026 – National Student Hackathon'), 'Project Submission');
  assert.equal(L.shortStage('GHANEX BUILDATHON 2026 – Innovation & Project Development Challenge', 'Ghanex End-Of-Year Buildathon 2026'), 'Innovation & Project Development Challenge');
  assert.equal(L.shortStage('Campus Pitching Round', 'Startup Smackdown | Business Pitching Competition'), 'Campus Pitching Round');
  assert.equal(L.shortStage('Hackathon', 'Hackathon'), 'Hackathon');
  assert.equal(L.shortStage('Winners Announced', 'AWS MSP AI Hackathon'), 'Winners Announced');
});

test('lists who can enter and the existing-project rule', () => {
  assert.deepEqual(plain(L.rulesOf({ rules: { team: '1–4', women: true, students: true, existing: 'build' } })),
    { who: ['Team 1–4', 'Woman member required', 'Students only'], existing: 'Build at event', existingKey: 'build' });
  assert.deepEqual(plain(L.rulesOf({})), { who: [], existing: 'Not stated', existingKey: '' });
  assert.equal(L.rulesOf({ rules: { team: 'Solo', existing: 'idea' } }).who[0], 'Solo only');
  assert.equal(L.rulesOf({ rules: { existing: 'allowed' } }).existing, 'Allowed');
});

const EV = { id: 'unstop-1', name: 'Code Fest', url: 'https://unstop.com/x-1', mode: 'offline', city: 'Pune', country: 'India' };
test('makes calendar entries: deadlines as deadlines, events as ranges', () => {
  const items = L.calItems(EV, [
    { n: 'Submissions', k: 'submit', s: '2026-12-01T00:00:00Z', e: '2027-01-05T18:30:00Z' },
    { n: 'Round 2: Grand Finale', k: 'event', s: '2027-01-10', e: '2027-01-11' },
    { n: 'Results', k: 'result', s: '2027-01-20T10:00:00Z', e: '' },
  ]);
  assert.equal(items.length, 3);
  assert.equal(items[0].end, Date.parse('2027-01-05T18:30:00Z'));
  assert.equal(items[0].end - items[0].start, 1800000);
  assert.equal(items[1].allDay, true);
  assert.equal(items[1].title, 'R2: Grand Finale · Code Fest');
  assert.equal(items[2].end - items[2].start, 3600000);
  assert.equal(items[0].location, 'Pune, India');
});

test('writes an .ics file calendars can read', () => {
  const items = L.calItems({ ...EV, name: 'Code, Fest; 2027 with a very long name that goes past seventy-five bytes for sure' }, [
    { n: 'Final', k: 'event', s: '2027-01-10', e: '2027-01-11' },
    { n: 'Results', k: 'result', s: '2027-01-20T10:00:00Z', e: '' },
  ]);
  const out = L.ics(items, Date.parse('2026-12-26T00:00:00Z'));
  assert.match(out, /^BEGIN:VCALENDAR\r\n/);
  assert.match(out, /DTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270112\r\n/);
  assert.match(out, /DTSTART:20270120T100000Z\r\nDTEND:20270120T110000Z/);
  assert.match(out, /SUMMARY:Final · Code\\, Fest\\; 2027/);
  assert.match(out, /DTSTAMP:20261226T000000Z/);
  for (const line of out.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  assert.match(out, /END:VCALENDAR\r\n$/);
});

test('makes a Google Calendar link', () => {
  const [day, timed] = L.calItems(EV, [{ n: 'Final', k: 'event', s: '2027-01-10', e: '' }, { n: 'Results', k: 'result', s: '2027-01-20T10:00:00Z', e: '' }]);
  const u = new URL(L.googleUrl(day));
  assert.equal(u.host, 'calendar.google.com');
  assert.equal(u.searchParams.get('dates'), '20270110/20270111');
  assert.equal(new URL(L.googleUrl(timed)).searchParams.get('dates'), '20270120T100000Z/20270120T110000Z');
});

test('merges this device and the account, the latest change winning', () => {
  const device = { statuses: { a: 'going', b: 'interested', c: 'applied' }, tracked: { a: { id: 'a' } }, dates: { a: [{ n: 'X', k: 'other', s: '2027-01-01' }] }, project: { idea: 'old' }, stamps: { 's:a': 5, 's:b': 1, p: 1 } };
  const account = { statuses: { b: 'rejected', d: 'going' }, dates: {}, project: { idea: 'new' }, tracked: { d: { id: 'd' } }, stamps: { 's:b': 3, 's:c': 9, 'd:a': 2, p: 4 } };
  const m = plain(L.merge(device, account));
  assert.deepEqual(m.statuses, { a: 'going', b: 'rejected', d: 'going' }, 'c was removed on the account later');
  assert.deepEqual(Object.keys(m.tracked).sort(), ['a', 'd']);
  assert.deepEqual(m.dates, {}, 'the account removed the date later');
  assert.equal(m.project.idea, 'new');
  assert.equal(m.stamps['s:c'], 9);
  // Saved on the device before there were stamps: kept unless the account changed it.
  assert.deepEqual(plain(L.merge({ statuses: { x: 'going' } }, {})).statuses, { x: 'going' });
  assert.deepEqual(plain(L.merge({}, null)), { statuses: {}, dates: {}, project: null, tracked: {}, stamps: {} });
});
