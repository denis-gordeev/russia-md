import { execFile as execFileCallback } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import matter from 'gray-matter';
import { fromMarkdown } from 'mdast-util-from-markdown';

const execFile = promisify(execFileCallback);
const repoRoot = process.cwd();
const knowledgeRoot = path.join(repoRoot, 'russia-knowledge');
const categoryFolders = [
  'Art',
  'Culture',
  'Economy',
  'Food',
  'Geography',
  'History',
  'Lifestyle',
  'Music',
  'Nature',
  'People',
  'Society',
  'Technology',
];

const folderToRouteCategory = new Map(
  categoryFolders.map((folder) => [folder, folder.toLowerCase()]),
);

const ciMode = process.argv.includes('--ci');
const stagedMode = process.argv.includes('--staged');
const ciDiffBase = process.env.CONTENT_DIFF_BASE?.trim();
const ciDiffHead = process.env.CONTENT_DIFF_HEAD?.trim();

function lineAndColumn(text, index) {
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  const lastLineStart = before.lastIndexOf('\n');
  const column = index - lastLineStart;
  return { line, column };
}

async function getSelectedPaths() {
  if (!stagedMode && !ciMode) {
    return null;
  }

  try {
    let stdout = '';

    if (stagedMode) {
      ({ stdout } = await execFile('git', [
        '-c',
        'core.quotepath=false',
        'diff',
        '--cached',
        '--name-only',
        '--diff-filter=ACMR',
        '--',
        'russia-knowledge',
      ]));
    } else {
      const resolvedCiBase =
        ciDiffBase && ciDiffBase !== '0000000000000000000000000000000000000000'
          ? ciDiffBase
          : null;
      const candidateDiffs = [];

      if (resolvedCiBase && ciDiffHead) {
        candidateDiffs.push([resolvedCiBase, ciDiffHead, 'three-dot']);
      }

      candidateDiffs.push(['HEAD^1', 'HEAD^2', 'three-dot']);

      if (resolvedCiBase) {
        candidateDiffs.push([resolvedCiBase, 'HEAD', 'three-dot']);
        candidateDiffs.push([resolvedCiBase, 'HEAD', 'two-dot']);
      } else {
        candidateDiffs.push(['HEAD~1', 'HEAD', 'two-dot']);
      }

      for (const [left, right, mode] of candidateDiffs) {
        try {
          const range = mode === 'three-dot' ? `${left}...${right}` : left;
          const diffArgs = [
            '-c',
            'core.quotepath=false',
            'diff',
            '--name-only',
            '--diff-filter=ACMR',
            ...(mode === 'three-dot' ? [range] : [left, right]),
            '--',
            'russia-knowledge',
          ];
          const result = await execFile('git', diffArgs);
          stdout = result.stdout;
          break;
        } catch {
          continue;
        }
      }
    }

    const files = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith('.md'));

    return new Set(files);
  } catch (error) {
    if (ciMode) {
      console.warn(
        `Warning: could not resolve CI markdown diff, skipping internal reference validation. ${error.message}`,
      );
      process.exit(0);
    }

    console.warn(
      `Warning: could not resolve staged markdown files, falling back to full scan. ${error.message}`,
    );
    return null;
  }
}

function normalizeInternalPath(rawPath) {
  return rawPath.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/';
}

function findKnownArticles(articles) {
  const validRoutes = new Set();
  const validSlugs = new Set();
  const validTitles = new Set();

  for (const article of articles) {
    validRoutes.add(`/${article.category}/${article.slug}`);
    validSlugs.add(article.slug);
    if (typeof article.title === 'string' && article.title.trim() !== '') {
      validTitles.add(article.title.trim());
    }
  }

  return { validRoutes, validSlugs, validTitles };
}

function collectMarkdownLinkErrors({
  body,
  relativePath,
  validRoutes,
  errors,
}) {
  const markdownLinkPattern = /\]\((\/[^)\s]+)\)/g;

  for (const match of body.matchAll(markdownLinkPattern)) {
    const rawPath = match[1];
    const normalizedPath = normalizeInternalPath(rawPath);

    if (normalizedPath === '/') {
      continue;
    }

    const parts = normalizedPath.split('/').filter(Boolean);
    if (parts.length !== 2) {
      continue;
    }

    const [category, slug] = parts;
    const { line, column } = lineAndColumn(body, match.index);

    if (category !== category.toLowerCase()) {
      errors.push(
        `${relativePath}:${line}:${column}: internal link category must be lowercase: ${rawPath}`,
      );
      continue;
    }

    const canonicalPath = `/${category}/${slug}`;
    if (!validRoutes.has(canonicalPath)) {
      errors.push(
        `${relativePath}:${line}:${column}: internal link target does not exist: ${rawPath}`,
      );
    }
  }
}

function collectLinkDestinationWhitespaceErrors({
  body,
  relativePath,
  errors,
}) {
  // Bare whitespace is not part of an HTTP(S) URL: it must be removed or
  // percent-encoded. Keep angle-bracket destinations untouched because
  // CommonMark explicitly permits spaces in `](<https://example.test/a b>)`.
  const whitespaceUrlPattern =
    /\]\((?:\s+https?:\/\/[^)<>]*|https?:\/\/[^)<>]*\s+[^)<>]*)\)/g;
  const errorsByLine = new Map();

  for (const match of body.matchAll(whitespaceUrlPattern)) {
    const { line, column } = lineAndColumn(body, match.index);
    const existing = errorsByLine.get(line);

    if (existing) {
      existing.count += 1;
    } else {
      errorsByLine.set(line, { column, count: 1 });
    }
  }

  for (const [line, { column, count }] of errorsByLine) {
    errors.push(
      `${relativePath}:${line}:${column}: ${count} HTTP(S) markdown link destination(s) contain unencoded whitespace; remove padding or encode intentional spaces as %20`,
    );
  }
}

function collectWikilinkErrors({
  body,
  relativePath,
  validSlugs,
  validTitles,
  errors,
}) {
  const wikilinkPattern = /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g;

  for (const match of body.matchAll(wikilinkPattern)) {
    const target = match[1].trim();
    if (target === '') {
      continue;
    }

    if (validSlugs.has(target) || validTitles.has(target)) {
      continue;
    }

    const { line, column } = lineAndColumn(body, match.index);
    errors.push(
      `${relativePath}:${line}:${column}: wikilink target does not match a known article slug or title: [[${target}]]`,
    );
  }
}

function warnAboutMediaPlaceholders({ body, relativePath, frontmatterLines }) {
  const placeholder =
    /^[ \t]{0,3}\[(?:image|photo|illustration|video|изображение|фото|картинка|иллюстрация|видео)[:：][^\]\r\n]*\][ \t]*\r?$/gimu;
  const matches = [...body.matchAll(placeholder)];
  if (matches.length === 0) return;

  const paragraphs = fromMarkdown(body).children.filter(
    (node) => node.type === 'paragraph',
  );

  for (const match of matches) {
    const start = match.index + match[0].indexOf('[');
    const end = match.index + match[0].lastIndexOf(']') + 1;
    const isPlainText = paragraphs.some((paragraph) =>
      paragraph.children.some(
        (node) =>
          node.type === 'text' &&
          node.position.start.offset <= start &&
          node.position.end.offset >= end,
      ),
    );
    if (!isPlainText) continue;

    const { line, column } = lineAndColumn(body, start);
    console.warn(
      `Warning: ${relativePath}:${frontmatterLines + line}:${column}: media placeholder will appear as text. Replace it with actual media or remove it.`,
    );
  }
}

const selectedPaths = await getSelectedPaths();
const allArticles = [];

for (const folderName of categoryFolders) {
  const categoryDir = path.join(knowledgeRoot, folderName);
  let entries = [];

  try {
    entries = await readdir(categoryDir, { withFileTypes: true });
  } catch {
    continue;
  }

  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !entry.name.endsWith('.md') ||
      entry.name.startsWith('_')
    ) {
      continue;
    }

    const absolutePath = path.join(categoryDir, entry.name);
    const relativePath = path.relative(repoRoot, absolutePath);
    const raw = await readFile(absolutePath, 'utf-8');
    const parsed = matter(raw);

    allArticles.push({
      relativePath,
      body: parsed.content,
      frontmatterLines:
        raw.slice(0, raw.length - parsed.content.length).split('\n').length - 1,
      slug: path.basename(entry.name, '.md').normalize('NFC'),
      title: parsed.data.title,
      category: folderToRouteCategory.get(folderName),
    });
  }
}

const { validRoutes, validSlugs, validTitles } = findKnownArticles(allArticles);
const errors = [];
let scannedFiles = 0;

for (const article of allArticles) {
  if (selectedPaths && !selectedPaths.has(article.relativePath)) {
    continue;
  }

  scannedFiles += 1;
  warnAboutMediaPlaceholders(article);
  collectMarkdownLinkErrors({
    body: article.body,
    relativePath: article.relativePath,
    validRoutes,
    errors,
  });
  collectLinkDestinationWhitespaceErrors({
    body: article.body,
    relativePath: article.relativePath,
    errors,
  });
  collectWikilinkErrors({
    body: article.body,
    relativePath: article.relativePath,
    validSlugs,
    validTitles,
    errors,
  });
}

if (scannedFiles === 0) {
  console.log(
    'No content markdown files matched the current selection; no internal references to validate.',
  );
  process.exit(0);
}

if (errors.length > 0) {
  console.error(
    `Internal reference validation failed with ${errors.length} error(s):`,
  );
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log(
  `Internal reference validation passed for ${scannedFiles} content file(s).`,
);
