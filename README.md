# VanishingTrades

**Connecting artisans to the world.**

A place to keep the endangered crafts of Karnataka alive: artisans record their stories by voice or
text, an AI step transcribes and translates them, a person reviews every line before it joins the
public archive, buyers and learners chat with artisans directly, and learners apply for
apprenticeships that end in a certificate anyone can check.

After a sale or a finished course both sides review each other once: buyers and learners rate the
artisan in public, artisans rate the buyer and score the learner on technique, effort and
reliability. There are no payments in the app, so a sale is what the artisan marks as sold.

Built around two UN Sustainable Development Goals:

| Goal                                                   | In the product                                           |
| ------------------------------------------------------ | -------------------------------------------------------- |
| **SDG 11.4**, safeguarding cultural heritage (primary) | the reviewed story archive in Kannada, Hindi and English |
| **SDG 8**, decent work and economic growth             | artisan profiles, priced pieces, direct buyer enquiries  |

Roles: artisan, learner, buyer, four area reviewers (story, gallery, verification, report) and one
admin. Each reviewer can work only in their own area of the Approvals Hub; the admin can work in all
of them and also manages people, the audit log and the impact dashboard. New and edited gallery
pieces wait for the gallery reviewer before they are public.

Six features that each rest on one computer-science idea (the algorithms live in `shared/`):

| Feature                                                          | Idea                                                                        | Where                         |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------- |
| Similar pieces on every piece page, with the shared words        | TF-IDF + cosine similarity                                                  | `shared/similar.js`           |
| Search suggestions that forgive spelling mistakes                | trie prefix search + Damerau–Levenshtein edit distance                      | `shared/suggest.js`           |
| Artisan map with "Near me"                                       | MongoDB 2dsphere index + `$geoNear`, Haversine distance                     | `shared/geo.js`               |
| Live chat, "typing…" and unread counts                           | WebSockets (Socket.IO rooms), polling where sockets are not available       | `server/src/realtime.js`      |
| QR code on certificates that opens the check page                | QR encoding                                                                 | `client/src/pages/Verify.jsx` |
| Craft trail: the shortest route through up to 8 chosen workshops | travelling salesman: nearest neighbour + 2-opt, checked against every order | `shared/trail.js`             |

## Quick start

Requirements: Node 20+ and npm. MongoDB is optional for trying it out.

**Just the website, no server** (in-browser mock with the demo world):

```bash
cd client
npm install
npm run dev
```

Open <http://localhost:5173>, go to _Sign in_ and pick _Try as artisan_ (or any role).

**Website + real API + database**, without installing MongoDB:

```bash
cd server
npm install
npm run dev:memory
```

and in a second terminal:

```bash
cd client
npm install
npm run dev:real   # the client against the API on localhost:4000
```

With your own MongoDB or Atlas: copy `server/.env.example` to `server/.env`, set `MONGODB_URI`, then
`npm run seed` and `npm run dev` in `server/`.

Demo accounts (mock and seeded database): `demo-<role>@vanishingtrades.test` / `demo1234` for
`artisan`, `learner`, `buyer`, `story-reviewer`, `gallery-reviewer`, `verification-reviewer`,
`report-reviewer`, `admin`.

## Tests

```bash
cd client && npm test       # 110 tests: components, chat and reviews, URL filters, player keys, dark-mode colours, jest-axe
cd server && npm test       # 48 tests: contract parity (mock vs server), live chat, security, uploads, AI, seed
```

Results, the mutation check, the end-to-end run, Lighthouse and bundle sizes are in
[`docs/TESTING.md`](docs/TESTING.md).

## Repository

```
client/   React app (see client/README.md)
server/   Express API (see server/README.md)
shared/   code both use: validation, search, response shapes, impact maths, sample AI, seed world
docs/     API_CONTRACT.md (source of truth), DESIGN_PLAN.md, DESIGN_CRITIQUE.md, DECISIONS.md, TESTING.md
scripts/  e2e smoke test, screenshots + overflow check, Lighthouse (need playwright-core/lighthouse)
DEPLOY.md               Atlas + Render + Vercel, step by step
TRANSLATIONS_TO_REVIEW.md   every Kannada/Hindi string for a native speaker to check
render.yaml             Render blueprint for the API
CONTRIBUTING.md         branches, commits, pull requests for a team of 3–4
```

The browser scripts in `scripts/` need tools that are deliberately not project dependencies:
install `playwright-core` (and `lighthouse` for the Lighthouse script) in any folder and point
`PLAYWRIGHT_DIR` at it. They use your installed Chrome or Edge (set `BROWSER_PATH` otherwise).

## Honest notes

- Every artisan, story and number in the demo world is fictional; the crafts and places are real.
  Practitioner counts are illustrative and always labelled SAMPLE.
- Without an AI key the transcription and translation come from a deterministic sample provider and
  are labelled SAMPLE. With `AI_PROVIDER=groq` and a free Groq key they are real.
- The Kannada and Hindi text has not yet been checked by a native speaker.
