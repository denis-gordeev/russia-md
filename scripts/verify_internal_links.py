#!/usr/bin/env python3

import html.parser
import multiprocessing as mp
import os
import random
import re
import sys
from pathlib import Path
from urllib.parse import quote, unquote, urljoin, urlsplit


DIST_DIR = Path(sys.argv[1])
SAMPLE_SIZE = int(sys.argv[2]) if len(sys.argv) > 2 else 0
EXTERNAL_HREF = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//)", re.IGNORECASE)


class LinkExtractor(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.anchors = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.anchors.add(attrs["id"])
        if tag == "a" and attrs.get("name"):
            self.anchors.add(attrs["name"])
        if tag != "a":
            return
        href = (attrs.get("href") or "").strip()
        if href and not EXTERNAL_HREF.match(href):
            self.links.append(href)


def path_exists(path_cache, path):
    cached = path_cache.get(path)
    if cached is not None:
        return cached

    decoded = unquote(path).lstrip("/")
    exact = DIST_DIR / decoded
    as_html = DIST_DIR / f"{decoded}.html"
    as_index = exact / "index.html"

    exists = exact.is_file() or as_html.is_file() or as_index.is_file()
    path_cache[path] = exists
    return exists


def scan_chunk(files):
    broken = []
    checked = 0
    path_cache = {}

    for html_file in files:
        page = html_file.relative_to(DIST_DIR).as_posix()
        page_path = page.removesuffix("index.html") if html_file.name == "index.html" else page
        page_url = "/" + quote(page_path)
        parser = LinkExtractor()
        parser.feed(html_file.read_text(encoding="utf-8"))
        seen = set()
        for href in parser.links:
            if href in seen:
                continue
            seen.add(href)
            checked += 1
            # Check rendered IDs rather than guessing the Markdown renderer's
            # heading slugs. This also covers explicit anchors and footnotes.
            if href.startswith("#"):
                fragment = unquote(href[1:])
                exists = not fragment or fragment in parser.anchors
            else:
                target_path = urlsplit(urljoin(page_url, href)).path
                exists = path_exists(path_cache, target_path)
            if not exists:
                broken.append((page, href))

    return checked, broken


def chunk_files(files, workers):
    if workers <= 1:
        return [files]
    size = max(1, (len(files) + workers - 1) // workers)
    return [files[i : i + size] for i in range(0, len(files), size)]


def main():
    html_files = sorted(DIST_DIR.rglob("*.html"))

    if SAMPLE_SIZE > 0 and SAMPLE_SIZE < len(html_files):
        rng = random.Random(42)
        html_files = sorted(rng.sample(html_files, SAMPLE_SIZE))

    workers = min(8, os.cpu_count() or 1, len(html_files) or 1)
    chunks = chunk_files(html_files, workers)

    if workers > 1 and len(chunks) > 1:
        with mp.Pool(processes=workers) as pool:
            results = pool.map(scan_chunk, chunks)
    else:
        results = [scan_chunk(chunks[0] if chunks else [])]

    checked = sum(item[0] for item in results)
    broken = [entry for _, items in results for entry in items]

    if broken:
        print(f"Broken internal links found: {len(broken)} of {checked}", file=sys.stderr)
        for page, href in broken:
            path = unquote(href.split("#", 1)[0].split("?", 1)[0])
            hint = ""
            if path.startswith("/russia-knowledge/") and path.endswith(".md"):
                hint = " (repository Markdown path; use the published article URL)"
            print(f"- {page}: {href}{hint}", file=sys.stderr)
        sys.exit(1)

    print(f"Verified {checked} internal links across {len(html_files)} HTML files.")


if __name__ == "__main__":
    main()
