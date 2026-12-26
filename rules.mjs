// Who can enter an event, and whether an existing project may be submitted. Used by fetch.mjs.
// Read from the sites' own fields where they have them, else from the description. No AI, no keys.
// A rule the source doesn't state stays out of the result, so the page can say "Not stated".
//
// The result: { team: '1–4' | '2–4' | 'Solo' | '', women: true?, students: true?, existing: 'allowed' | 'build' | 'idea' | '' }

const num = (x) => { const n = Number(x); return Number.isInteger(n) && n > 0 && n < 100 ? n : 0; };

export function teamText(min, max) {
  min = num(min); max = num(max);
  if (!min && !max) return '';
  if (max === 1) return 'Solo';
  if (!min) min = 1;
  if (!max || max < min) return `${min}+`;
  return min === max ? `${max}` : `${min}–${max}`;
}

const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
const n = (s) => WORD_NUM[String(s).toLowerCase()] || Number(s);

// "Team size: 2-4 members", "teams of 1 to 4", "a team can have up to 4 members", "solo participation only"
export function teamFromText(text = '') {
  const t = String(text);
  let m = new RegExp(`team(?:s)?\\s*(?:size|of|(?:can|must|should) (?:have|consist of)|comprising|consisting of)?\\s*(?:is|should be|:|-)?\\s*(?:of\\s+)?(?:minimum\\s+|min\\.?\\s+)?${N}\\s*(?:-|–|—|to)\\s*(?:maximum\\s+|max\\.?\\s+)?${N}\\s*(?:members|participants|people|persons|students)?`, 'i').exec(t);
  if (m) return teamText(n(m[1]), n(m[2]));
  m = new RegExp(`(?:between|from)\\s+${N}\\s*(?:-|–|—|to|and)\\s*${N}\\s*(?:members|participants|people|persons)\\b`, 'i').exec(t);
  if (m) return teamText(n(m[1]), n(m[2]));
  m = new RegExp(`(?:team(?:s)?\\b[^.\\n]{0,40}?)?(?:up to|upto|maximum of|max(?:imum)?\\.?)\\s*${N}\\s*(?:members|participants|people|persons)\\b`, 'i').exec(t);
  if (m && /team|member/i.test(m[0])) return teamText(1, n(m[1]));
  if (/\b(individual|solo) (participation|entries) only\b|\bonly (individual|solo) (participation|participants|entries)\b|\bno teams\b/i.test(t)) return 'Solo';
  return '';
}

// At least one woman / female member in each team.
const WOMEN = [
  /\b(at ?least|minimum( of)?|min\.?)\s*(one|1)\s*(\(1\)\s*)?(female|woman|women|girl)\s*(member|participant|candidate|student|teammate)?/i,
  /\b(female|woman|women|girl)\s*(member|participant|candidate|representation)?\b[^.\n]{0,30}\b(is|are)\s*(mandatory|compulsory|required|a must)\b/i,
  /\b(mandatory|compulsory|must (have|include))\b[^.\n]{0,30}\b(one|1|a)\s*(female|woman|girl)\b/i,
  /\beach team (must|should) (have|include)[^.\n]{0,20}\b(female|woman|girl)\b/i,
];
export const womenRequired = (text = '') => WOMEN.some((re) => re.test(String(text)));

// Open to students only (school or college). "Everyone can apply" or professionals welcome: not student-only.
export function studentsOnly(text = '', eligible = []) {
  const tags = eligible.map((x) => String(x).toLowerCase());
  if (tags.length) {
    if (tags.some((x) => /everyone|all|professional|working|fresher|graduate(?!s? students)|experienced/.test(x))) return false;
    if (tags.every((x) => /student|undergraduate|postgraduate|ug|pg|school|college|engineering|mba|b\.?tech|m\.?tech/.test(x))) return true;
  }
  const t = String(text);
  if (/\b(professionals?|working|anyone|everyone|open to all)\b[^.\n]{0,40}\b(can|may|are (welcome|eligible))\b/i.test(t)) return false;
  return /\b(only (for |open to )?(college |university |school |currently enrolled |enrolled )?students)\b|\bstudents only\b|\bopen (only )?to (all )?(currently enrolled |enrolled )?(college |university |school |engineering )?students\b|\bmust be (a )?(currently enrolled |enrolled |full-time )?students?\b|\bvalid (college|student|university) (id|identity card)\b/i.test(t);
}

// Existing projects: allowed, must be built at the event, or only an idea is asked for.
const BUILD = /\b(must|should|has to|have to|needs? to) be (built|created|developed|written|coded|started)\b[^.\n]{0,30}\b(during|within|at) the (hackathon|event|submission period|competition)\b|\b(pre-?existing|existing|previous(ly built)?|old) (projects?|code|work|solutions?)\b[^.\n]{0,30}\b(are |is |will be )?(not (allowed|permitted|accepted|eligible)|disqualified|prohibited)\b|\b(no|not) (pre-?existing|existing|previous) (projects?|code|work)\b|\b(built|start) from scratch\b|\bnewly created\b/i;
const ALLOWED = /\b(existing|pre-?existing|ongoing|previous(ly built)?|already built) (projects?|products?|solutions?|startups?|work)\b[^.\n]{0,30}\b(are |is |can be |may be )?(allowed|welcome|permitted|accepted|eligible|submitted)\b|\byou (can|may) (submit|bring|continue|use) (an? )?(existing|ongoing|previous) (project|product|work)\b|\bboth new and existing projects\b/i;
const IDEA = /\b(no (prototype|coding|code|working model|implementation) (is )?(required|needed|necessary))\b|\b(only|just) (an? )?(idea|concept|ppt|presentation|pitch deck)( is)? (required|needed)\b|\bidea(s)?( stage)? (only|submission only)\b|\bpitch(ing)? (your|an) idea\b/i;
const NEEDS_BUILD = /\b(prototype|mvp|working model|demo video|github|source code|deploy\w*|repository)\b/i;

export function existingRule(text = '', kind = 'hackathon') {
  const t = String(text);
  if (ALLOWED.test(t)) return 'allowed';
  if (BUILD.test(t)) return 'build';
  if (IDEA.test(t)) return 'idea';
  if (kind === 'ideathon' && /\b(idea|ppt|presentation|pitch deck|abstract)\b/i.test(t) && !NEEDS_BUILD.test(t)) return 'idea';
  return '';
}

// Every rule for one event. `fields` are the source's own: { min, max, eligible: [..], women }.
export function rulesOf({ text = '', kind = 'hackathon', min, max, eligible = [], women } = {}) {
  const out = {};
  const team = teamText(min, max) || teamFromText(text);
  if (team) out.team = team;
  if (women === true || womenRequired(text)) out.women = true;
  if (studentsOnly(text, eligible)) out.students = true;
  const existing = existingRule(text, kind);
  if (existing) out.existing = existing;
  return out;
}

// Later sources fill in what earlier ones left out (the listing first, then the event's own page).
export function mergeRules(...list) {
  const out = {};
  for (const r of list) for (const [k, v] of Object.entries(r || {})) if (v && !out[k]) out[k] = v;
  return out;
}
