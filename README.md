# HackRadar

Every open hackathon, ideathon and workshop in one list, sorted by deadline.

## Open it

**👉 [hackradar-in.vercel.app](https://hackradar-in.vercel.app)**

No sign-up, works on phone and laptop. On a phone, use "Add to Home screen" to keep it like an app.

HackRadar collects open and upcoming events from Devpost, Unstop, Devfolio and MLH into one list: online events from anywhere in the world, plus in-person and hybrid ones in India. It has two parts: a small Node script that fetches the events, and a website to browse them.

## The website

- **List:** every open event grouped like a timetable (closing in the next 3 days, this week, next week, then by month), with big "days left" numbers that turn gold and red as the deadline gets close.
- **Filters:** hackathons, ideathons or workshops; anywhere, online or in person; city; your status; closing this week; search.
- **My project** (optional): describe your idea, let it pick categories, and events that match get a "Matches" tag and their own filter.
- **My status:** mark events Interested, Applied, Shortlisted, Rejected or Going. Saved on your device only.
- **Stage tracker:** mark an event Interested (or Applied, Shortlisted, Going) and all its dates appear under it: submission, shortlist, final, results, with days left. If the organiser hasn't listed a date, add it yourself. **My tracker** puts the dates of every event you marked in one list, and keeps them after applications close.
- **Teams:** make a team for any event you track and send the invite link (WhatsApp or copied). Everyone votes In, Maybe or Out and shares one status and the dates. A different team for each event, no sign-up: anyone with the link can join, and whoever made the team can remove people or make a new link.
- **Date filter:** only show events whose apply-by date or event day is on or after a date you pick.
- **Calendar:** event days or apply-by dates, colour-coded by in person, online India and online international.
- Event names open the event's own page in your browser, where you're already signed in.
- Install it on your phone with "Add to Home screen". The last list still opens offline.
- The list refreshes itself every 12 hours (a GitHub Action reruns the script).
- Visits are counted anonymously with Vercel Web Analytics. No cookies, no accounts.

Run your own copy (for changing the code):

```
npm run fetch   # writes site/hackathons.json
npm run dev     # http://localhost:3030
npm test        # tests for the stage dates and the teams
```

### Switching teams on

Teams need a small Redis database. On Vercel: open the project, **Storage**, add **Upstash for Redis** (free plan), connect it to the project, then redeploy. Vercel sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` by itself. Without them the website works as usual and the team buttons stay hidden. The local preview keeps teams in memory.

## The fetch script

- Pulls every open or upcoming hackathon from the four sites, plus ideathons (innovation challenges, idea and pitch contests) and workshops from Unstop. No API keys, no packages.
- Tags each event with topics such as AI, agriculture, health, fintech, climate, cyber or hardware (the `CATEGORIES` list).
- Merges an event listed on two sites into one entry.
- Tags each event as in person (India), online national (India) or online international.
- Reads each event's own page (once a day) for its stage dates (`stages.mjs`), without AI. Check them on the event's page: organisers move them.
- Writes `hackathons.json` sorted by application deadline, with name, links, mode, city and country, event dates, deadline, prize, themes and source. If every site fails, the old list is kept.

```
node fetch.mjs                      # writes hackathons.json next to the script
node fetch.mjs site/hackathons.json # writes the website's copy
```

Needs Node 18 or newer. It prints how many events each site returned and how many were kept. If one site fails, the others still run.

## Change it for yourself

- **Location filter:** the `keep` filter near the bottom of `fetch.mjs`, and the `INDIA_WORDS` list of cities.
- **Topics:** the `CATEGORIES` list in `fetch.mjs`. The website's names for them are in `site/logic.js` (`TOPICS`); keep the ids the same.

## Notes

- The script reads the sites' public listing endpoints, the same ones their own pages use. They are not official APIs, so they can change without warning. If a site stops working, check its field names first.
- Always check the event's own page before you apply: dates and prizes come from the listing sites.

## Licence

MIT
