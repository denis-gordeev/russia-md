"""Regression coverage for links in rendered pages."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


CHECKER = Path(__file__).with_name("verify_internal_links.py")


class RenderedAnchorTests(unittest.TestCase):
    def check_html(self, html, *, page="index.html", targets=()):
        with tempfile.TemporaryDirectory() as directory:
            for target in targets:
                path = Path(directory, target)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
            source = Path(directory, page)
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_text(html, encoding="utf-8")
            return subprocess.run(
                [sys.executable, str(CHECKER), directory],
                capture_output=True,
                text=True,
            )

    def test_rendered_ids_unicode_legacy_names_and_empty_fragment(self):
        result = self.check_html('''
            <a href="#section-1">Forward reference</a>
            <h2 id="section-1">Section</h2>
            <h2 id="раздел">Раздел</h2>
            <a href="#%D1%80%D0%B0%D0%B7%D0%B4%D0%B5%D0%BB">Encoded</a>
            <a name="legacy"></a><a href="#legacy">Legacy</a>
            <div id="a&amp;b"></div><a href="#a%26b">Entity</a>
            <a href="#">Top</a><a href="/">Home</a>
        ''')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Verified 6 internal links", result.stdout)

    def test_missing_and_malformed_fragments_fail_with_page_and_href(self):
        result = self.check_html('''
            <h2 id="translated-heading">Heading</h2>
            <a href="#original-heading">Untranslated anchor</a>
            <a href="#original-heading">Duplicate link</a>
            <a href="#%ZZ">Malformed escape</a>
        ''')
        self.assertEqual(result.returncode, 1)
        self.assertIn("Broken internal links found: 2 of 2", result.stderr)
        self.assertIn("index.html: #original-heading", result.stderr)
        self.assertIn("index.html: #%ZZ", result.stderr)

    def test_escaped_code_comments_and_external_fragments_are_ignored(self):
        result = self.check_html('''
            <pre>&lt;a href="#missing"&gt;Example&lt;/a&gt;</pre>
            <!-- <a href="#missing">Comment</a> -->
            <a href="https://example.test/#missing">External</a>
        ''')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Verified 0 internal links", result.stdout)

    def test_missing_page_still_fails(self):
        result = self.check_html('<a href="/missing#section">Missing page</a>')
        self.assertEqual(result.returncode, 1)
        self.assertIn("index.html: /missing#section", result.stderr)

    def test_relative_links_resolve_from_the_page_url(self):
        result = self.check_html('''
            <a href="..">Category</a>
            <a href="../%D1%82%D0%B5%D1%81%D1%82/?view=1#heading">Sibling</a>
            <a href="./details">Child</a>
            <a href="?view=1">Current page</a>
            <a href="//example.test/page">External</a>
            <a href="mailto:info@example.test">Email</a>
        ''', page="art/example/index.html", targets=(
            "art/index.html", "art/тест/index.html", "art/example/details/index.html",
        ))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Verified 4 internal links", result.stdout)

    def test_broken_relative_article_link_reports_original_destination(self):
        result = self.check_html('''
            <a href="missing.md">Unpublished Markdown file</a>
        ''', page="art/example/index.html", targets=("missing.md",))
        self.assertEqual(result.returncode, 1)
        self.assertIn("art/example/index.html: missing.md", result.stderr)

    def test_broken_article_source_path_explains_published_url(self):
        result = self.check_html('''
            <a href="/russia-knowledge/Art/example.md?view=1#section">Article source</a>
            <a href="/docs/example.md">Other Markdown file</a>
        ''')
        self.assertEqual(result.returncode, 1)
        self.assertIn(
            "/russia-knowledge/Art/example.md?view=1#section "
            "(repository Markdown path; use the published article URL)",
            result.stderr,
        )
        self.assertIn("index.html: /docs/example.md\n", result.stderr)


if __name__ == "__main__":
    unittest.main()
