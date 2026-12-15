#!/usr/bin/env python3
"""Build dist/: static assets, one folder per game, and a generated index."""
import html
import re
import shutil
import sys
from pathlib import Path
from string import Template

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
TITLE = re.compile(r"<title>(.*?)</title>", re.I | re.S)


def main():
    games = []
    for d in sorted(p for p in (ROOT / "games").iterdir() if p.is_dir() and not p.name.startswith(".")):
        page = d / "index.html"
        if d.name == "static":
            sys.exit('error: a game cannot be named "static" (reserved for shared assets)')
        if not page.is_file():
            sys.exit(f"error: games/{d.name}/ has no index.html")
        m = TITLE.search(page.read_text(encoding="utf-8"))
        if not m or not m.group(1).strip():
            sys.exit(f"error: games/{d.name}/index.html has no <title>")
        games.append((d, html.unescape(m.group(1).strip())))

    shutil.rmtree(DIST, ignore_errors=True)
    shutil.copytree(ROOT / "static", DIST / "static", ignore=shutil.ignore_patterns("index.template.html", ".*"))
    for d, _ in games:
        shutil.copytree(d, DIST / d.name, ignore=shutil.ignore_patterns(".*"))
    items = "\n".join(f'      <li><a href="/{d.name}/">{html.escape(t)}</a></li>' for d, t in games)
    template = Template((ROOT / "static" / "index.template.html").read_text(encoding="utf-8"))
    (DIST / "index.html").write_text(template.substitute(GAME_LIST=items), encoding="utf-8")
    print(f"built {len(games)} game(s) -> {DIST}")


if __name__ == "__main__":
    main()
