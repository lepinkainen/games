# games

Small browser games, one self-contained folder each. Static site, vanilla JS, no dependencies.

## Add a game

1. Create `games/<name>/index.html` (lowercase, kebab-case folder name; `static` and `api` are reserved).
2. Give it a `<title>`; the index page lists games by title.
3. Link the shared base explicitly: `<link rel="stylesheet" href="/static/common.css" />`, and the favicon `/static/favicon.svg`.
4. Keep game scripts and assets inside the game's folder.

## Shared playing cards

Preview the deck at [/static/cards.html](/static/cards.html) on the running site.
Each card is a symbol in one SVG sprite. Use the rank (`A`, `2` through `10`, `J`, `Q`, `K`)
followed by the suit (`S`, `H`, `D`, `C`), or use `joker`.

The [card backs](/static/cards.html#card-backs) are `back` (Emerald, the default),
`back-arcade`, `back-sunset`, `back-circuit` and `back-kitsune`. Include
`/static/card-backs.js` to iterate over `cardBacks` as `[id, label]` pairs and
call `preferredCardBack()` to read the player's choice. Solitaire's **Backs**
button saves the symbol ID under `card-back` in local storage.

```html
<svg viewBox="0 0 100 140" width="80" role="img" aria-label="10 of hearts">
  <use href="/static/cards.svg#10H" />
</svg>
```

For a labelled game button, set `aria-hidden="true"` and `pointer-events: none` on
the SVG so the button handles interaction and announces the card.

## Build and run locally

```sh
python3 build.py              # writes dist/
python3 -m http.server -d dist 8000
```

Open http://localhost:8000/. Requires Python 3 only.

## High scores

`api/scores.mjs` (Vercel Node function, `GET`/`POST /api/scores`) keeps a shared top 10 per board in Upstash Redis through its REST API (no SDK, no npm). `static/scores.js` renders the list and the initials form.

- Env vars (server only): `KV_REST_API_URL`, `KV_REST_API_TOKEN`. Keys are `scores:<VERCEL_ENV or development>:<board>`, so previews and local runs never touch production scores.
- New board: add it to `BOARDS` in `api/scores.mjs` (score range, direction, or `timed` for time only), then call `highScores("<board>")` / `setBoard` / `offer` from the game, which loads `/static/scores.js`.
- Scores are client-reported, so plausible fake scores are possible. The server only bounds them (ranges, rate limit, name rules).
- Locally, `python3 -m http.server` still plays every game (the list shows "High scores unavailable"). To try scores use `vercel dev` with the env vars pulled.
- Tests: `node --test` (Node 20+, in-memory fake Redis, no network).

## Deployment

Hosted on Vercel via its GitHub integration (see `vercel.json`): a push to `main` deploys production, and every pull request gets a preview deployment.
