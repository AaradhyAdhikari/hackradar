# HackRadar

Every open hackathon, ideathon and workshop in one list, sorted by deadline.

HackRadar is a small Node script that collects open and upcoming hackathons from Devpost, Unstop, Devfolio and MLH into one list. I use it to find hackathons where I can present my project.

## What it does

- Pulls every open or upcoming hackathon from the four sites, plus ideathons (innovation challenges, idea and pitch contests) and workshops from Unstop. No API keys, no packages.
- Tags each event with categories such as AI, agriculture, health, fintech, climate, cyber or hardware (the `CATEGORIES` list), so you can find events that match your own project.
- Keeps online hackathons from anywhere in the world, plus in-person and hybrid ones in India.
- Merges an event that is listed on two sites into one entry.
- Tags each event as in person (India), online national (India) or online international.
- Marks a "good fit" from the event's own title, themes and description (AI, agents, voice, assistants, productivity, open theme). Plain keyword matching, no AI calls.
- Writes `hackathons.json`, sorted by application deadline, with name, link, mode, city and country, event dates, application deadline, prize, themes and source.

## Run it

Needs Node 18 or newer.

```
node fetch.mjs
```

It prints how many events each site returned and how many were kept. If one site fails, the others still run.

## Change it for yourself

- **Location filter:** the `keep` filter near the bottom of `fetch.mjs`, and the `INDIA_WORDS` list of cities.
- **Good-fit keywords:** the `FIT` list. Each entry has a label, a pattern and a weight. An event needs a score of 5 or more.

## Notes

- The script reads the sites' public listing endpoints, the same ones their own pages use. They are not official APIs, so they can change without warning. If a site stops working, check its field names first.
- `hackathons.json` is not committed. Run the script to make your own.
- I view the list in a private dashboard with a deadline-sorted table, a calendar and per-event statuses, refreshed every 12 hours. That page is not part of this repo.

## Licence

MIT
