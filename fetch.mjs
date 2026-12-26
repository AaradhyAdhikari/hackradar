// HackRadar: pulls open/upcoming hackathons from Devpost, Unstop, Devfolio and MLH,
// keeps online events worldwide + offline/hybrid events in India, merges duplicates,
// marks "good fit for Novi", and writes hackathons.json next to this file.
// Run: node fetch.mjs        (Node 18+, no packages, no API keys)

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { addStages, carryClosed } from './stages.mjs';
import { rulesOf, mergeRules } from './rules.mjs';

// Where to write: `node fetch.mjs site/hackathons.json` for the website, else next to this file.
const OUT = process.argv[2] ? resolve(process.argv[2]) : join(dirname(fileURLToPath(import.meta.url)), 'hackathons.json');
const META = join(dirname(OUT), 'meta.json');
const UA = { 'user-agent': 'Mozilla/5.0 (personal hackathon tracker)', accept: 'application/json' };
const NOW = Date.now();

const strip = (html = '') =>
  String(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const iso = (d) => (d ? new Date(d).toISOString() : null);

async function getJSON(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

// ---------- India detection ----------
const INDIA_WORDS = /\b(india|bharat|mumbai|pune|delhi|new delhi|bengaluru|bangalore|hyderabad|chennai|kolkata|ahmedabad|jaipur|noida|gurugram|gurgaon|chandigarh|lucknow|indore|bhopal|nagpur|kochi|coimbatore|vellore|thiruvananthapuram|trivandrum|goa|surat|vadodara|bhubaneswar|patna|guwahati|mysuru|mysore|manipal|mangaluru|visakhapatnam|vizag|vijayawada|kanpur|roorkee|kharagpur|varanasi|dehradun|ranchi|raipur|nashik|aurangabad|tumakur|madurai|tiruchirappalli|trichy|warangal|iit|nit|iiit|bits pilani)\b/i;
const isIndia = (...parts) => INDIA_WORDS.test(parts.filter(Boolean).join(' '));

// ---------- Devpost date text: "Oct 30 - Dec 04, 2026", "Nov 10 - 20, 2026", "Dec 01, 2026 - Jan 15, 2027"
function devpostDates(txt = '') {
  const m = txt.match(/^([A-Za-z]{3}) (\d{1,2})(?:, (\d{4}))? - (?:([A-Za-z]{3}) )?(\d{1,2}), (\d{4})$/);
  if (!m) return { start: null, end: null };
  const [, m1, d1, y1, m2, d2, y2] = m;
  const end = new Date(`${m2 || m1} ${d2}, ${y2} 23:59:00`);
  let start = new Date(`${m1} ${d1}, ${y1 || y2}`);
  if (!y1 && start > end) start.setFullYear(start.getFullYear() - 1);
  return { start: iso(start), end: iso(end) };
}

// ---------- Sources ----------
async function devpost() {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const d = await getJSON(`https://devpost.com/api/hackathons?status[]=upcoming&status[]=open&per_page=50&page=${page}`);
    for (const h of d.hackathons) {
      if (h.invite_only) continue;
      const loc = h.displayed_location?.location || '';
      const online = /^online$/i.test(loc);
      const { start, end } = devpostDates(h.submission_period_dates);
      out.push({
        source: 'Devpost', sid: `devpost-${h.id}`, name: h.title, url: h.url,
        mode: online ? 'online' : 'offline', city: online ? '' : loc, country: online ? '' : (isIndia(loc) ? 'India' : ''),
        start, end, deadline: end, // Devpost: submit by the end of the submission period
        prize: /^\D*0$/.test(strip(h.prize_amount).replace(/\s/g, '')) ? '' : strip(h.prize_amount).replace(/\s/g, ''),
        themes: (h.themes || []).map((t) => t.name), org: h.organization_name || '',
        text: '', rules: {},
      });
    }
    if (!d.hackathons.length || page * 50 >= d.meta.total_count) break;
  }
  return out;
}

const IDEA_WORDS = /\b(ideathon|idea|ideas|pitch|pitching|b-?plan|business plan|innovation challenge|ideatex|startup)\b/i;

// Unstop list: opportunity = hackathons | competitions | workshops.
// pick(h) returns the kind to keep it as ('hackathon' | 'ideathon' | 'workshop') or null to skip it.
async function unstopList(opportunity, pick) {
  const out = [];
  for (let page = 1; page <= 30; page++) {
    const d = (await getJSON(`https://unstop.com/api/public/opportunity/search-result?opportunity=${opportunity}&oppstatus=open&per_page=50&page=${page}`)).data;
    for (const h of d.data) {
      const kind = pick(h);
      if (!kind) continue;
      const a = h.address_with_country_logo || {};
      const rr = h.regnRequirements || {};
      const cash = (h.prizes || []).reduce((s, p) => s + (+p.cash || 0), 0);
      const cur = (h.prizes || []).find((p) => p.currencyCode)?.currencyCode || 'INR';
      out.push({
        source: 'Unstop', kind, sid: `unstop-${h.id}`, name: h.title, url: `https://unstop.com/${h.public_url}`,
        mode: h.region === 'online' ? 'online' : h.region === 'hybrid' ? 'hybrid' : 'offline',
        city: a.city || '', country: a.country?.name || '',
        start: null, end: iso(h.end_date), deadline: iso(rr.end_regn_dt || h.end_date), opens: iso(h.start_date),
        prize: cash ? `${cur === 'INR' ? '₹' : cur + ' '}${cash.toLocaleString('en-IN')}` : '',
        themes: [...new Set([...(h.required_skills || []).map((s) => s.skill), ...(h.workfunction || []).map((w) => w.name)])].slice(0, 8),
        org: h.organisation?.name || '', guessedThemes: true, // Unstop skill tags are auto-generated
        text: strip(h.details).slice(0, 3000),
        rules: rulesOf({ text: strip(h.details), kind, ...unstopRuleFields(h) }),
      });
    }
    if (page >= d.last_page) break;
  }
  return out;
}

// Unstop's own fields: team size, and who is eligible ("Engineering Students", "Everyone can apply").
export function unstopRuleFields(h) {
  const rr = h.regnRequirements || {};
  const eligible = (h.filters || []).filter((f) => /eligib/i.test(f.type || '')).map((f) => f.name).filter(Boolean);
  return { min: rr.min_team_size ?? h.min_team_size, max: rr.max_team_size ?? h.max_team_size, eligible };
}

const unstop = () => unstopList('hackathons', (h) => (IDEA_WORDS.test(h.title) ? 'ideathon' : 'hackathon'));
// Ideathons: innovation challenges, plus idea / pitch / business-plan contests from the competitions list.
const unstopIdeathons = () => unstopList('competitions', (h) =>
  h.type === 'hackathons' ? null // already in the hackathons list
    : h.subtype === 'workshops' ? 'workshop'
    : h.subtype === 'innovation_challenge' || IDEA_WORDS.test(h.title) ? 'ideathon' : null);
const unstopWorkshops = () => unstopList('workshops', () => 'workshop');
async function devfolio() {
  const out = [];
  for (const type of ['application_open', 'upcoming']) {
    const d = await getJSON('https://api.devfolio.co/api/search/hackathons', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type, from: 0, size: 200 }),
    });
    for (const { _source: h } of d.hits.hits) {
      const hs = h.hackathon_setting || {};
      const prizeTotal = (h.prizes || []).reduce((s, p) => s + (+p.amount || 0), 0);
      out.push({
        source: 'Devfolio', sid: `devfolio-${h.uuid}`, name: h.name,
        url: hs.subdomain ? `https://${hs.subdomain}.devfolio.co/` : `https://devfolio.co/hackathons/${h.slug}`,
        mode: h.is_online ? 'online' : 'offline', city: h.city || '', country: h.country || '',
        start: iso(h.starts_at), end: iso(h.ends_at), deadline: iso(hs.reg_ends_at || h.starts_at),
        prize: prizeTotal ? `₹${prizeTotal.toLocaleString('en-IN')}` : '',
        themes: (h.themes || []).map((t) => t.name || t.theme?.name || t).filter((t) => typeof t === 'string'),
        org: h.hosted_by?.name || '',
        text: [h.tagline, strip(h.desc)].filter(Boolean).join(' ').slice(0, 3000),
        rules: rulesOf({ text: strip(h.desc), min: hs.team_min, max: hs.team_size }),
      });
    }
  }
  return out;
}

async function mlh() {
  const r = await fetch('https://www.mlh.com/seasons/2027/events', { headers: { 'user-agent': UA['user-agent'] } });
  const html = await r.text();
  const m = html.match(/<script data-page="app" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('MLH page format changed');
  const events = JSON.parse(m[1]).props.upcomingEvents || [];
  return events.map((e) => ({
    source: 'MLH', sid: `mlh-${e.id}`, name: e.name.trim(),
    url: e.websiteUrl || `https://www.mlh.com${e.url}`,
    mode: e.formatType === 'digital' ? 'online' : e.formatType === 'hybrid' ? 'hybrid' : 'offline',
    city: e.venueAddress?.city || e.location || '', country: e.venueAddress?.country === 'IN' ? 'India' : (e.venueAddress?.country || ''),
    start: iso(e.startsAt), end: iso(e.endsAt), deadline: null,
    prize: '', themes: e.customFields?.hackathon_focus || [], org: e.organizationName || '', text: '', rules: {},
  }));
}

// ---------- Novi fit (keywords only, no AI) ----------
const FIT = [
  ['voice', /\b(voice|speech|speak|conversational|talk(ing)? to)\b/i, 3],
  ['assistant', /\b(assistant|copilot|personal ai)\b/i, 3],
  ['agents', /\b(agents?|agentic|multi-agent|autonomous)\b/i, 3],
  ['AI / LLM', /\b(ai|a\.i\.|artificial intelligence|llms?|gen ?ai|generative|machine learning|gpt|gemini|claude)\b/i, 2],
  ['productivity', /\b(productivity|automation|workflow|developer tools?|dev ?tools)\b/i, 2],
  ['open theme', /\b(open ended|open innovation|open theme|any theme|open track|no theme)\b/i, 2],
  ['mobile / android', /\b(android|mobile app)\b/i, 1],
];
function fit(e) {
  const head = [e.name, ...(e.guessedThemes ? [] : e.themes)].join(' | ');
  const body = `${e.text} ${e.guessedThemes ? e.themes.join(' ') : ''}`;
  const why = [];
  let score = 0;
  for (const [label, re, w] of FIT) {
    if (re.test(head)) { score += w * 2; why.push(label); }
    else if (re.test(body)) { score += w; why.push(label); }
  }
  return { fit: score >= 5, fitScore: score, fitWhy: why };
}

// ---------- Categories (keywords only, no AI) ----------
// The page uses the same ids to match events to the user's project. Keep the two lists in step.
export const CATEGORIES = {
  ai: /\b(ai|a\.i\.|artificial intelligence|machine learning|ml|deep learning|llms?|gen ?ai|generative|agents?|agentic|nlp|computer vision|neural|gpt|chatbot|data science)\b/i,
  agriculture: /\b(agri\w*|agriculture|farm\w*|crops?|soil|harvest|irrigation|livestock|dairy|food security|rural)\b/i,
  health: /\b(health\w*|medical|medicine|healthcare|hospital|clinical|patients?|biotech|bioinformatics|drug|mental health|disease|diagnos\w*|genetics|neuro\w*)\b/i,
  fintech: /\b(fintech|finance|financial|banking|bank|payments?|trading|bfsi|insurance|lending|wealth|stock|quant\w*|investment)\b/i,
  web3: /\b(blockchain|web3|crypto\w*|defi|smart contracts?|ethereum|solana|nft|dao|decentrali[sz]ed)\b/i,
  climate: /\b(climate|sustainab\w*|green|energy|environment\w*|carbon|renewable|solar|ev|electric vehicle|water|waste|recycl\w*)\b/i,
  education: /\b(education|educational|edtech|learning platform|teaching|teachers?|classroom|e-?learning|tutor\w*)\b/i,
  cyber: /\b(cyber\w*|security|ctf|capture the flag|ethical hacking|privacy|forensics|osint|malware|vulnerabilit\w*)\b/i,
  hardware: /\b(hardware|iot|internet of things|robot\w*|embedded|drones?|electronics|circuits?|fpga|sensors?|arduino|raspberry)\b/i,
  gaming: /\b(games?|gaming|gamedev|ar|vr|xr|ar\/vr|metaverse|unity|esports)\b/i,
  social: /\b(social good|social impact|civic|accessibility|government|smart city|disaster|police|women|safety|ngo|community|sdg)\b/i,
  mobility: /\b(mobility|automotive|transport\w*|traffic|logistics|supply chain|aviation|aerospace|space|satellite)\b/i,
  business: /\b(business|startup|entrepreneur\w*|marketing|case study|consulting|product management|strategy|b-?plan|e-?commerce)\b/i,
  devtools: /\b(productivity|developer tools?|dev ?tools|devops|cloud|automation|workflow|open source|apis?|saas|web development|full stack)\b/i,
};
const OPEN_THEME = /\b(open ended|open innovation|open theme|any theme|open track|no theme|no restrictions)\b/i;

function categorize(e) {
  const head = [e.name, ...(e.guessedThemes ? [] : e.themes)].join(' | ');
  const tags = e.guessedThemes ? e.themes.join(' | ') : '';
  const cats = [];
  for (const [id, re] of Object.entries(CATEGORIES)) {
    if (re.test(head) || re.test(tags)) { cats.push(id); continue; }
    const hits = (e.text.match(new RegExp(re.source, 'gi')) || []).length;
    if (hits >= 3) cats.push(id); // mentioned repeatedly in the description
  }
  return { categories: cats, open: OPEN_THEME.test(`${head} ${e.text}`) };
}

// ---------- Merge duplicates ----------
const key = (name) => name.toLowerCase().replace(/\b(20\d\d|hackathon|hack|edition|season|the)\b/g, '')
  .replace(/[^a-z0-9]/g, '');
const PRIORITY = ['Devfolio', 'Unstop', 'Devpost', 'MLH'];

function merge(list) {
  const byKey = new Map();
  for (const e of list) {
    const k = `${e.kind}:${key(e.name) || e.sid}`;
    const prev = byKey.get(k);
    if (!prev) { byKey.set(k, { ...e, links: [{ source: e.source, url: e.url }] }); continue; }
    prev.links.push({ source: e.source, url: e.url });
    // Keep event dates from one site: take both from the entry that has a real start date.
    if (e.start && e.end && !prev.start) { prev.start = e.start; prev.end = e.end; }
    for (const f of ['city', 'country', 'start', 'end', 'deadline', 'opens', 'prize', 'org']) if (!prev[f] && e[f]) prev[f] = e[f];
    prev.rules = mergeRules(prev.rules, e.rules);
    prev.themes = [...new Set([...prev.themes, ...e.themes])].slice(0, 10);
    prev.text = `${prev.text} ${e.text}`.slice(0, 4000);
    if (PRIORITY.indexOf(e.source) < PRIORITY.indexOf(prev.source)) { prev.source = e.source; prev.sid = e.sid; prev.url = e.url; }
  }
  return [...byKey.values()];
}

// ---------- Main ----------
const results = await Promise.allSettled([devpost(), unstop(), devfolio(), mlh(), unstopIdeathons(), unstopWorkshops()]);
const names = ['Devpost', 'Unstop', 'Devfolio', 'MLH', 'Unstop ideathons', 'Unstop workshops'];
const all = [];
const counts = {};
results.forEach((r, i) => {
  if (r.status === 'fulfilled') { all.push(...r.value); counts[names[i]] = r.value.length; }
  else { counts[names[i]] = `failed: ${r.reason?.message}`; }
});
// Hackathon sites: an event named like an ideathon / pitch contest counts as an ideathon.
const IDEATHON_NAME = /\b(ideathon|idea(s)? (challenge|competition|pitch\w*|contest)|pitch(ing)? (competition|contest|day)|business plan|b-?plan)\b/i;
for (const e of all) if (!e.kind) e.kind = IDEATHON_NAME.test(e.name) ? 'ideathon' : 'hackathon';

const keep = all.filter((e) => {
  if (e.deadline && Date.parse(e.deadline) < NOW) return false; // applications closed
  if (!e.deadline && e.end && Date.parse(e.end) < NOW) return false;
  if (e.mode === 'online') return true;
  return /india/i.test(e.country) || isIndia(e.city, e.country);
});

const rows = merge(keep).map((e) => {
  const f = fit(e);
  const c = categorize(e);
  if (isIndia(e.city, e.country) && !e.country) e.country = 'India';
  // scope: offline (in person / hybrid in India), online-india (national), online-intl (international)
  const indianSite = e.links.some((l) => l.source === 'Unstop' || l.source === 'Devfolio');
  const scope = e.mode !== 'online' ? 'offline'
    : (/india/i.test(e.country) || (indianSite && !e.country) || isIndia(e.name, e.org)) ? 'online-india' : 'online-intl';
  return {
    kind: e.kind, scope,
    categories: c.categories.join(','), open: c.open,
    id: e.sid, name: e.name, url: e.url,
    sources: e.links.map((l) => l.source).join(', '),
    links: e.links.map((l) => `${l.source}|${l.url}`).join(' '),
    mode: e.mode, city: e.city, country: e.country,
    start: e.start, end: e.end, deadline: e.deadline, ...(e.opens ? { opens: e.opens } : {}),
    prize: e.prize, rules: e.rules || {}, themes: e.themes.join(', '), org: e.org,
    fit: f.fit, fitWhy: f.fitWhy.join(', '),
  };
}).sort((a, b) => (Date.parse(a.deadline || a.end || '2100-01-01') - Date.parse(b.deadline || b.end || '2100-01-01')));

// Every site failed (blocked or down): keep the last list instead of writing an empty one.
if (!rows.length) {
  console.error('No events fetched, so the old list was kept.', counts);
  process.exit(1);
}
// Every stage of each event (submission, shortlist, final, results), read from its own page.
let oldRows = [];
try { if (existsSync(OUT)) oldRows = JSON.parse(readFileSync(OUT, 'utf8')); } catch { /* unreadable: start again */ }
const carried = carryClosed(oldRows, rows);
rows.unshift(...carried);
const stages = await addStages(rows, oldRows);
// Rules the event's own page states fill in what the listing left out.
for (const r of rows) {
  r.rules = mergeRules(r.rules, r.pageRules);
  if (!Object.keys(r.rules).length) delete r.rules;
}
console.log(`Stage dates: read ${stages.read} pages, ${stages.failed} failed, ${rows.filter((r) => r.stages?.length).length} events have some. ${carried.length} closed events kept.`);

writeFileSync(OUT, JSON.stringify(rows, null, 0).replace(/\},\{/g, '},\n{'));
writeFileSync(META, JSON.stringify({ updated: new Date().toISOString(), kept: rows.length, sources: counts }, null, 2));
console.log('Fetched:', counts);
const byKind = (k) => rows.filter((r) => r.kind === k).length;
console.log(`Kept ${rows.length} (online worldwide + offline/hybrid in India): ${byKind('hackathon')} hackathons, ${byKind('ideathon')} ideathons, ${byKind('workshop')} workshops. ${rows.filter((r) => r.fit).length} good fit for Novi -> ${OUT}`);
