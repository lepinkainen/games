# games

Small browser games, one self-contained folder each. Static site, vanilla JS, no dependencies.

## Add a game

1. Create `games/<name>/index.html` (lowercase, kebab-case folder name; `static` is reserved).
2. Give it a `<title>`; the index page lists games by title.
3. Link the shared base explicitly: `<link rel="stylesheet" href="/static/common.css" />`, and the favicon `/static/favicon.svg`.
4. Keep game scripts and assets inside the game's folder.

## Build and run locally

```sh
python3 build.py              # writes dist/
python3 -m http.server -d dist 8000
```

Open http://localhost:8000/. Requires Python 3 only.

## Deployment

Hosted on Vercel via its GitHub integration (see `vercel.json`): a push to `main` deploys production, and every pull request gets a preview deployment.
