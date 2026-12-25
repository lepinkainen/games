# CLAUDE.md

Static multi-game site. Stdlib-only Python build, vanilla HTML/CSS/JS, no npm, no frameworks, no CI.

## Layout

- `games/<name>/index.html`: one self-contained game per folder, assets beside it. Built to `dist/<name>/`.
- `static/`: shared assets, built to `dist/static/` (`common.css`, `favicon.svg`, `scores.js`). `index.template.html` is the index page (`$GAME_LIST`, `string.Template`) and is not copied.
- `build.py`: builds `dist/` (gitignored). Fails if a game has no `index.html` or `<title>`, or is named `static` or `api`.
- `docs/`: notes that are not deployed. Read `docs/horde-balance.md` before changing numbers in `games/horde/sim.js`.

## High scores

- `api/scores.mjs`: Node function, Web-standard `GET`/`POST` exports at `/api/scores`. Upstash Redis REST via `fetch` (env `KV_REST_API_URL`, `KV_REST_API_TOKEN`, server only; never read `.env*`). Region `fra1` in `vercel.json` matches the database.
- `static/scores.js` (+ styles in `common.css`): `highScores(board)` returns `{setBoard, offer, dismiss}`. Games must keep working with the API down.
- A new board needs an entry in `BOARDS` (api) and a `highScores`/`setBoard` call in the game. Scores are client-reported; fakes are possible by design.
- Needs `vercel dev` locally. Tests: `node --test` (`tests/scores.test.mjs`, stubbed fetch, no network).

## Commands

- Build: `python3 build.py`
- Serve: `python3 -m http.server -d dist 8000`

## Conventions

- 2-space indent in HTML/CSS/JS.
- Pages link `/static/common.css` and `/static/favicon.svg` by absolute path; the build rewrites no HTML.
- No shared game engine; each game stands alone. Escape hatch for sharing is `static/` only when two games need it.
- Deploys are Vercel git integration only (push to `main` = production, PRs = previews). Don't add GitHub Actions.
