import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamText, teamFromText, womenRequired, studentsOnly, existingRule, rulesOf, mergeRules } from './rules.mjs';

test('writes team sizes short', () => {
  assert.equal(teamText(1, 4), '1–4');
  assert.equal(teamText(2, 2), '2');
  assert.equal(teamText(1, 1), 'Solo');
  assert.equal(teamText(0, 5), '1–5');
  assert.equal(teamText(3, 0), '3+');
  assert.equal(teamText(null, undefined), '');
  assert.equal(teamText('abc', 400), '');
});

test('reads team sizes from a description', () => {
  assert.equal(teamFromText('Team size: 2-4 members'), '2–4');
  assert.equal(teamFromText('Participants can form teams of 1 to 4.'), '1–4');
  assert.equal(teamFromText('A team can have up to 5 members.'), '1–5');
  assert.equal(teamFromText('Teams should consist of two to four students'), '2–4');
  assert.equal(teamFromText('Each team must have between 3 and 5 members'), '3–5');
  assert.equal(teamFromText('This is an individual participation only contest'), 'Solo');
  assert.equal(teamFromText('Prizes worth 2-4 lakh'), '');
  assert.equal(teamFromText('Up to 4 hours of mentoring'), '');
});

test('spots a required woman member', () => {
  assert.ok(womenRequired('Each team must have at least one female member.'));
  assert.ok(womenRequired('Minimum 1 woman participant per team'));
  assert.ok(womenRequired('Female member is mandatory in every team'));
  assert.ok(womenRequired('It is compulsory to include one girl in the team'));
  assert.ok(!womenRequired('Women in tech are encouraged to apply'));
  assert.ok(!womenRequired('Theme: women safety'));
});

test('spots student-only events', () => {
  assert.ok(studentsOnly('This hackathon is open to all college students across India.'));
  assert.ok(studentsOnly('Only students can participate. Carry a valid college ID.'));
  assert.ok(studentsOnly('', ['Engineering Students', 'MBA Students']));
  assert.ok(!studentsOnly('', ['Engineering Students', 'Working Professionals']));
  assert.ok(!studentsOnly('', ['Everyone can apply']));
  assert.ok(!studentsOnly('Students and professionals are welcome. Anyone can participate.'));
  assert.ok(!studentsOnly('A hackathon about education for students'));
});

test('reads the existing-project rule', () => {
  assert.equal(existingRule('Existing projects are allowed if you add new features.'), 'allowed');
  assert.equal(existingRule('You can submit an existing project.'), 'allowed');
  assert.equal(existingRule('All code must be written during the hackathon.'), 'build');
  assert.equal(existingRule('Pre-existing projects will be disqualified.'), 'build');
  assert.equal(existingRule('Projects must be newly created.'), 'build');
  assert.equal(existingRule('No prototype required, just your idea in a PPT.'), 'idea');
  assert.equal(existingRule('Submit your idea as a PPT', 'ideathon'), 'idea');
  assert.equal(existingRule('Submit a PPT and a working prototype', 'ideathon'), '');
  assert.equal(existingRule('Build cool things'), '');
});

test('puts every rule together, leaving out what is not stated', () => {
  assert.deepEqual(rulesOf({ text: 'Teams of 2-4. At least one female member. Open to all engineering students.', min: 0, max: 0 }),
    { team: '2–4', women: true, students: true });
  assert.deepEqual(rulesOf({ min: 1, max: 3, text: 'Team size 2-6' }), { team: '1–3' }, "the site's own field wins");
  assert.deepEqual(rulesOf({}), {});
  assert.deepEqual(mergeRules({ team: '1–4' }, { team: '2–4', existing: 'build' }), { team: '1–4', existing: 'build' });
});
