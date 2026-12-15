# CLAUDE.md

Static multi-game site. Stdlib-only Python build, vanilla HTML/CSS/JS, no npm, no frameworks, no CI.

## Layout

- `games/<name>/index.html`: one self-contained game per folder, assets beside it. Built to `dist/<name>/`.
- `static/`: shared assets, built to `dist/static/` (`common.css`, `favicon.svg`). `index.template.html` is the index page (`$GAME_LIST`, `string.Template`) and is not copied.
- `build.py`: builds `dist/` (gitignored). Fails if a game has no `index.html` or `<title>`, or is named `static`.

## Commands

- Build: `python3 build.py`
- Serve: `python3 -m http.server -d dist 8000`

## Conventions

- 2-space indent in HTML/CSS/JS.
- Pages link `/static/common.css` and `/static/favicon.svg` by absolute path; the build rewrites no HTML.
- No shared game engine; each game stands alone. Escape hatch for sharing is `static/` only when two games need it.
- Deploys are Vercel git integration only (push to `main` = production, PRs = previews). Don't add GitHub Actions.
