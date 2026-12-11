import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageKind, datesIn, stagesFromText, tidy, fromUnstop, fromDevpost, carryClosed, lastDay } from './stages.mjs';

const NOW = Date.parse('2026-12-11T06:00:00Z');

test('names a stage by what it is', () => {
  assert.equal(stageKind('Shortlisted Teams Announced'), 'shortlist');
  assert.equal(stageKind('Round 1 - PPT Submission'), 'submit');
  assert.equal(stageKind('Last Date to Register'), 'reg');
  assert.equal(stageKind('Final-Round Problem Statement Released'), 'problem');
  assert.equal(stageKind('Winner Announcement & Prize Distribution'), 'result');
  assert.equal(stageKind('Offline Grand Finale'), 'event');
  assert.equal(stageKind('Expert Mentorship'), 'other');
});

test('reads dates and ranges as organisers write them', () => {
  assert.deepEqual(datesIn('05 January 2027', NOW), { s: '2027-01-05', e: '' });
  assert.deepEqual(datesIn('29–30 January 2027', NOW), { s: '2027-01-29', e: '2027-01-30' });
  assert.deepEqual(datesIn('7th November – 15th December 2026', NOW), { s: '2026-11-07', e: '2026-12-15' });
  assert.deepEqual(datesIn('24 November 2026 – 17 December 2026', NOW), { s: '2026-11-24', e: '2026-12-17' });
  assert.deepEqual(datesIn('Jan 22, 2027', NOW), { s: '2027-01-22', e: '' });
  assert.deepEqual(datesIn('January 9th - 10th, 2027', NOW), { s: '2027-01-09', e: '2027-01-10' });
  assert.deepEqual(datesIn('30th December', NOW), { s: '2026-12-30', e: '' });
  assert.deepEqual(datesIn('2nd January', NOW), { s: '2027-01-02', e: '' }, 'no year: the next one coming');
  assert.equal(datesIn('31 February 2027', NOW), null);
  assert.equal(datesIn('Build with 12 marks', NOW), null);
});

test('finds stages in a description, with the name on the same line or the one above', () => {
  const s = stagesFromText([
    'Stage 04 — Preliminary Round Submission Deadline (PPT): 25 December 2026.',
    'Stage 05 — Shortlisted Teams Announced: 05 January 2027.',
    '22 December 2026: Shortlist Announcement (Top 30 Teams + 5 Waitlisted)',
    'Stage 3 &ndash; Three-Day Hackathon', '21 December &ndash; 23 December 2026',
    'Organised by the club since 5 January 2019, with more than nine hundred people who came along to it',
    'Breakfast is served on 23 February 2027',
  ].join('\n'), NOW);
  assert.deepEqual(s.map((x) => [x.n, x.k, x.s, x.e]), [
    ['Preliminary Round Submission Deadline (PPT)', 'submit', '2026-12-25', ''],
    ['Shortlisted Teams Announced', 'shortlist', '2027-01-05', ''],
    ['Shortlist Announcement (Top 30 Teams + 5 Waitlisted)', 'shortlist', '2026-12-22', ''],
    ['Three-Day Hackathon', 'event', '2026-12-21', '2026-12-23'],
  ]);
});

test('the same stage said twice is one stage, in date order', () => {
  const t = tidy([
    { n: 'Offline Grand Finale', k: 'event', s: '2027-02-22T03:00:00.000Z', e: '2027-02-23T15:00:00.000Z' },
    { n: 'Event Dates', k: 'event', s: '2027-02-22', e: '2027-02-23' },
    { n: 'Round 1 - PPT Submission', k: 'submit', s: '2026-11-16T00:00:00.000Z', e: '2027-01-15T18:29:00.000Z' },
  ]);
  assert.deepEqual(t.map((x) => x.n), ['Round 1 - PPT Submission', 'Offline Grand Finale']);
});

test('Unstop: rounds and important dates', () => {
  const s = fromUnstop({
    rounds: [{ start_date: '2026-12-01T10:00:00+05:30', end_date: '2026-12-15T23:59:00+05:30', details: [{ title: 'Round 1: Idea Submission' }] }],
    datesToshow: [{ title: 'Winner Announcement ', important_date: '2027-01-09 17:00:45+05:30' }],
    details: '<p>Shortlist: 20 December 2026</p>',
  }, NOW);
  assert.deepEqual(s.map((x) => [x.n, x.k]), [['Round 1: Idea Submission', 'submit'], ['Shortlist', 'shortlist'], ['Winner Announcement', 'result']]);
});

test('Devpost: the schedule table', () => {
  const s = fromDevpost('<table><tr><th>Period</th></tr><tr><td>Submissions</td><td data-iso-date="2026-12-12T08:00:00-05:00">x</td><td data-iso-date="2026-12-13T20:00:00-05:00">y</td></tr><tr><td>Winners Announced</td><td></td><td data-iso-date="2026-12-16T09:00:00-05:00">z</td></tr></table>');
  assert.deepEqual(s.map((x) => [x.n, x.k, x.s.slice(0, 10), x.e.slice(0, 10)]), [['Submissions', 'submit', '2026-12-12', '2026-12-14'], ['Winners Announced', 'result', '2026-12-16', '']]);
});

test('an event whose applications closed stays while a stage is still to come', () => {
  const old = [
    { id: 'a', url: 'u1', deadline: '2026-12-10T00:00:00Z', stages: [{ n: 'Finale', k: 'event', s: '2027-01-20', e: '' }] },
    { id: 'b', url: 'u2', deadline: '2026-12-10T00:00:00Z', stages: [{ n: 'Finale', k: 'event', s: '2026-12-01', e: '' }] },
    { id: 'c', url: 'u3', deadline: '2026-12-30T00:00:00Z', stages: [{ n: 'Finale', k: 'event', s: '2027-01-20', e: '' }] },
    { id: 'd', url: 'u4', deadline: '2026-12-10T00:00:00Z', stages: [{ n: 'Finale', k: 'event', s: '2027-01-20', e: '' }] },
  ];
  const kept = carryClosed(old, [{ id: 'd', url: 'u4' }], NOW);
  assert.deepEqual(kept.map((r) => [r.id, r.closed]), [['a', true]]);
  assert.equal(lastDay(old[0].stages), Date.parse('2027-01-20T23:59:59Z'));
});
