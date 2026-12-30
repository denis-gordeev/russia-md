import { execFile as execFileCallback } from 'child_process';
import { readdir, readFile, stat } from 'fs/promises';
import { promisify } from 'util';
import { pathToFileURL } from 'url';
import path from 'path';
import { decodeHTMLAttribute } from 'entities';
import matter from 'gray-matter';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import YAML from 'yaml';

const configuredRoot = process.env.SKILL_VALIDATOR_ROOT;
const root = configuredRoot ? path.resolve(configuredRoot) : process.cwd();
const skillsDir = path.join(root, 'skills');
const agentMetadataSchemaPath = path.join(
  skillsDir,
  'shared',
  'schemas',
  'agent-metadata.schema.json',
);
const markdownLinkStartPattern = /\[((?:\\[\s\S]|[^\]\\])*)\]\(/g;
const angleBracketDestinationPattern = /^<((?:\\[^\n]|[^<>\\\n])*)>/;
const markdownLinkEndPattern =
  /^(?:\s+(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^)\\])*\)))?\s*\)/;
const markdownDocumentCache = new Map();
const fullSkillValidationTriggers = [
  '.github/workflows/deploy.yml',
  '.github/workflows/skills.yml',
  'package-lock.json',
  'package.json',
  'scripts/validate-skill-examples.mjs',
];
const defaultMaxReportedMarkdownErrors = 10;
const defaultMaxReportedHiddenMarkdownSources = 5;
const maxSuggestedAnchors = 5;
const documentPaths = [
  path.join(root, 'README.md'),
  path.join(skillsDir, 'shared', 'references'),
  path.join(root, 'docs'),
];
const execFile = promisify(execFileCallback);

function parseCliArgs(argv) {
  const options = {
    base: null,
    changed: false,
    markdownErrorLimit: null,
    markdownHiddenFileLimit: null,
    staged: false,
    paths: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--base') {
      const value = argv[index + 1];
      if (!value || value.startsWith('-')) {
        fail('Expected a git revision after --base');
      }

      options.base = value;
      index += 1;
      continue;
    }

    if (arg === '--changed') {
      options.changed = true;
      continue;
    }

    if (arg === '--staged') {
      options.staged = true;
      continue;
    }

    if (arg === '--paths') {
      const value = argv[index + 1];

      if (!value || value.startsWith('--')) {
        fail('Expected a comma-separated path list after --paths');
      }

      options.paths.push(
        ...value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      );
      index += 1;
      continue;
    }

    if (arg === '--markdown-error-limit') {
      const value = argv[index + 1];

      if (!value || value.startsWith('--')) {
        fail('Expected a non-negative integer after --markdown-error-limit');
      }

      options.markdownErrorLimit = parseMarkdownErrorLimit(
        value,
        '--markdown-error-limit',
      );
      index += 1;
      continue;
    }

    if (arg === '--markdown-hidden-file-limit') {
      const value = argv[index + 1];

      if (!value || value.startsWith('--')) {
        fail(
          'Expected a non-negative integer after --markdown-hidden-file-limit',
        );
      }

      options.markdownHiddenFileLimit = parseMarkdownErrorLimit(
        value,
        '--markdown-hidden-file-limit',
      );
      index += 1;
      continue;
    }

    fail(`Unknown argument: ${arg}`);
  }

  if (options.changed && options.staged) {
    fail('Use either --changed or --staged, not both at once');
  }

  if (options.paths.length > 0 && (options.changed || options.staged)) {
    fail('Use --paths by itself, without --changed or --staged');
  }

  if (
    options.base &&
    (options.changed || options.staged || options.paths.length > 0)
  ) {
    fail('Use --base by itself, without --changed, --staged, or --paths');
  }

  return options;
}

function parseMarkdownErrorLimit(value, sourceLabel) {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  if (!/^\d+$/.test(value)) {
    fail(`${sourceLabel} must be a non-negative integer`);
  }

  return Number(value);
}

function resolveMarkdownErrorLimit(cliLimit) {
  if (cliLimit !== null) {
    return cliLimit;
  }

  const envLimit = parseMarkdownErrorLimit(
    process.env.SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS,
    'SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS',
  );

  return envLimit ?? defaultMaxReportedMarkdownErrors;
}

function resolveHiddenMarkdownFileLimit(cliLimit) {
  if (cliLimit !== null) {
    return cliLimit;
  }

  const envLimit = parseMarkdownErrorLimit(
    process.env.SKILL_VALIDATOR_MAX_HIDDEN_MARKDOWN_FILES,
    'SKILL_VALIDATOR_MAX_HIDDEN_MARKDOWN_FILES',
  );

  return envLimit ?? defaultMaxReportedHiddenMarkdownSources;
}

async function listSkillDirs(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && entry.name !== 'shared')
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

async function listMarkdownFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        return listMarkdownFiles(fullPath);
      }

      return entry.name.endsWith('.md') ? [fullPath] : [];
    }),
  );

  return files.flat().sort();
}

function fail(message) {
  throw new Error(message);
}

function formatYamlErrorLocation(error) {
  if (!Array.isArray(error?.linePos) || error.linePos.length === 0) {
    return '';
  }

  const [{ line, col }] = error.linePos;

  if (typeof line !== 'number' || typeof col !== 'number') {
    return '';
  }

  return `:${line}:${col}`;
}

function parseYamlDocument(yamlRaw, yamlPath) {
  try {
    return YAML.parse(yamlRaw);
  } catch (error) {
    const location = formatYamlErrorLocation(error);
    fail(
      `${path.relative(root, yamlPath)}${location}: invalid YAML (${error.message})`,
    );
  }
}

function validateValue(value, schema, currentPath) {
  const allowedTypes = Array.isArray(schema.type)
    ? schema.type
    : schema.type
      ? [schema.type]
      : [];

  if (allowedTypes.length > 0) {
    const matched = allowedTypes.some((type) => matchesType(value, type));
    if (!matched) {
      fail(
        `${currentPath}: expected type ${allowedTypes.join(' | ')}, got ${describeType(value)}`,
      );
    }
  }

  if (schema.enum && !schema.enum.includes(value)) {
    fail(
      `${currentPath}: expected one of ${schema.enum.join(', ')}, got ${JSON.stringify(value)}`,
    );
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      fail(`${currentPath}: expected >= ${schema.minimum}, got ${value}`);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      fail(`${currentPath}: expected <= ${schema.maximum}, got ${value}`);
    }
  }

  if (typeof value === 'string') {
    if (
      typeof schema.minLength === 'number' &&
      value.length < schema.minLength
    ) {
      fail(
        `${currentPath}: expected length >= ${schema.minLength}, got ${value.length}`,
      );
    }

    if (
      typeof schema.maxLength === 'number' &&
      value.length > schema.maxLength
    ) {
      fail(
        `${currentPath}: expected length <= ${schema.maxLength}, got ${value.length}`,
      );
    }

    if (schema.pattern) {
      const pattern = new RegExp(schema.pattern);
      if (!pattern.test(value)) {
        fail(
          `${currentPath}: expected to match ${schema.pattern}, got ${JSON.stringify(value)}`,
        );
      }
    }
  }

  if (typeof value === 'string' && schema.format === 'uri') {
    try {
      new URL(value);
    } catch {
      fail(
        `${currentPath}: expected a valid URI, got ${JSON.stringify(value)}`,
      );
    }
  }

  if (Array.isArray(value) && schema.items) {
    value.forEach((item, index) =>
      validateValue(item, schema.items, `${currentPath}[${index}]`),
    );
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!(key in value)) {
          fail(`${currentPath}: missing required property ${key}`);
        }
      }
    }

    if (schema.properties) {
      for (const [key, propertySchema] of Object.entries(schema.properties)) {
        if (key in value) {
          validateValue(value[key], propertySchema, `${currentPath}.${key}`);
        }
      }
    }

    const definedProperties = new Set(Object.keys(schema.properties ?? {}));

    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!definedProperties.has(key)) {
          fail(`${currentPath}: unexpected property ${key}`);
        }
      }
    } else if (
      schema.additionalProperties &&
      typeof schema.additionalProperties === 'object'
    ) {
      for (const [key, propertyValue] of Object.entries(value)) {
        if (!definedProperties.has(key)) {
          validateValue(
            propertyValue,
            schema.additionalProperties,
            `${currentPath}.${key}`,
          );
        }
      }
    }
  }
}

function matchesType(value, type) {
  switch (type) {
    case 'array':
      return Array.isArray(value);
    case 'object':
      return (
        value !== null && typeof value === 'object' && !Array.isArray(value)
      );
    case 'null':
      return value === null;
    default:
      return typeof value === type;
  }
}

function describeType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

async function ensureExists(filePath) {
  try {
    await stat(filePath);
  } catch {
    fail(`Missing required file: ${path.relative(root, filePath)}`);
  }
}

async function getPathStats(filePath) {
  try {
    return await stat(filePath);
  } catch {
    return null;
  }
}

async function pathExists(filePath) {
  return (await getPathStats(filePath)) !== null;
}

function shouldSkipLink(target) {
  return (
    target.startsWith('//') ||
    target.startsWith('http://') ||
    target.startsWith('https://') ||
    target.startsWith('mailto:') ||
    target.startsWith('tel:')
  );
}

function resolveRepoPath(fromFile, target) {
  if (target.startsWith('/')) {
    return path.resolve(root, `.${target}`);
  }

  return path.resolve(path.dirname(fromFile), target);
}

function normalizeLinkTarget(rawTarget) {
  const [pathname] = rawTarget.split(/[?#]/, 1);
  return pathname.replace(/\\/g, '/');
}

function unescapeLinkDestination(target) {
  return target.replace(/\\([\\()&])/g, (escape, punctuation) =>
    punctuation === '\\' ? escape : punctuation,
  );
}

function decodeLinkPath(target) {
  try {
    return decodeURIComponent(target);
  } catch {
    return null;
  }
}

function countNewlines(value) {
  return (value.match(/\r\n|[\n\r]/g) ?? []).length;
}

function splitMarkdownLines(value) {
  return value.split(/\r\n|[\n\r]/);
}

function getMarkdownDocument(markdownPath, markdownRaw) {
  const cached = markdownDocumentCache.get(markdownPath);
  if (cached?.markdownRaw === markdownRaw) {
    return cached;
  }

  const normalized = markdownRaw.replace(/\r\n?/g, '\n');
  let parsed;

  try {
    // Keep caching here so a failed parse cannot leave a gray-matter cache entry.
    parsed = matter(normalized, {});
  } catch (error) {
    const pathLabel = path.relative(root, markdownPath);
    fail(`${pathLabel}: invalid YAML front matter (${error.message})`);
  }

  const contentStartIndex = normalized.length - parsed.content.length;
  const document = {
    markdownRaw,
    content: parsed.content,
    bodyStartLine: countNewlines(normalized.slice(0, contentStartIndex)) + 1,
    anchorIndex: null,
  };
  markdownDocumentCache.set(markdownPath, document);
  return document;
}

function getLineNumberForIndex(content, index, bodyStartLine) {
  const prefix = content.slice(0, index);
  const newlineCount = countNewlines(prefix);
  return bodyStartLine + newlineCount;
}

function extractLinkFragment(rawTarget) {
  const hashIndex = rawTarget.indexOf('#');
  if (hashIndex === -1) {
    return '';
  }

  return rawTarget.slice(hashIndex + 1).trim();
}

function decodeLinkFragment(fragment) {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return null;
  }
}

function createMarkdownSlug(value) {
  return value
    .replace(/<[^>]+>/g, '')
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function computeLevenshteinDistance(left, right) {
  if (left === right) {
    return 0;
  }

  if (left.length === 0) {
    return right.length;
  }

  if (right.length === 0) {
    return left.length;
  }

  let previousRow = Array.from(
    { length: right.length + 1 },
    (_, index) => index,
  );

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    const currentRow = [leftIndex + 1];

    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex] === right[rightIndex] ? 0 : 1;
      currentRow.push(
        Math.min(
          currentRow[rightIndex] + 1,
          previousRow[rightIndex + 1] + 1,
          previousRow[rightIndex] + substitutionCost,
        ),
      );
    }

    previousRow = currentRow;
  }

  return previousRow[right.length];
}

export function getNearestAnchorSuggestions(fragment, anchors) {
  if (!fragment || anchors.size === 0) {
    return [];
  }

  const similarityThreshold = Math.max(2, Math.ceil(fragment.length * 0.4));
  const familySizes = new Map();
  const matches = [];

  for (const anchor of anchors) {
    const family = getAnchorSuggestionFamily(anchor);
    familySizes.set(family, (familySizes.get(family) ?? 0) + 1);
  }

  for (const anchor of anchors) {
    const distance = computeLevenshteinDistance(fragment, anchor);

    if (distance <= similarityThreshold) {
      const family = getAnchorSuggestionFamily(anchor);
      matches.push({
        anchor,
        distance,
        family,
        familyDistance: computeLevenshteinDistance(fragment, family),
        familySize: familySizes.get(family) ?? 1,
        familyVariantRank: getAnchorSuggestionFamilyVariantRank(anchor, family),
      });
    }
  }

  matches.sort((left, right) => {
    if (left.familyDistance !== right.familyDistance) {
      return left.familyDistance - right.familyDistance;
    }

    if (left.familySize !== right.familySize) {
      return right.familySize - left.familySize;
    }

    if (left.familyVariantRank !== right.familyVariantRank) {
      return left.familyVariantRank - right.familyVariantRank;
    }

    if (left.distance !== right.distance) {
      return left.distance - right.distance;
    }

    return left.anchor.localeCompare(right.anchor);
  });

  return matches.map(({ anchor }) => anchor);
}

function getAnchorSuggestionFamily(anchor) {
  return anchor.replace(/-\d+$/, '');
}

function getAnchorSuggestionFamilyVariantRank(anchor, family) {
  if (anchor === family) {
    return 0;
  }

  const numericSuffixMatch = anchor.match(
    new RegExp(`^${escapeRegExpForRegex(family)}-(\\d+)$`),
  );
  if (numericSuffixMatch) {
    return Number.parseInt(numericSuffixMatch[1], 10);
  }

  return Number.MAX_SAFE_INTEGER;
}

function escapeRegExpForRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatNearestAnchorSuggestions(suggestions) {
  if (suggestions.length === 0) {
    return '';
  }

  if (suggestions.length === 1) {
    return `; nearest anchor: #${suggestions[0]}`;
  }

  const visibleSuggestions = suggestions.slice(0, maxSuggestedAnchors);
  const remainingCount = suggestions.length - visibleSuggestions.length;
  const truncatedSuffix =
    remainingCount > 0 ? `, ... (+${remainingCount} more)` : '';

  return `; nearest anchors: ${visibleSuggestions
    .map((suggestion) => `#${suggestion}`)
    .join(', ')}${truncatedSuffix}`;
}

function maskIgnoredMarkdownSyntax(line, state) {
  const masked = line.split('');
  let index = 0;

  const maskRange = (start, end) => {
    for (let maskIndex = start; maskIndex < end; maskIndex += 1) {
      masked[maskIndex] = ' ';
    }
  };

  while (index < line.length) {
    if (state.inHtmlComment) {
      const commentEnd = line.indexOf('-->', index);
      const endIndex = commentEnd === -1 ? line.length : commentEnd + 3;
      maskRange(index, endIndex);
      index = endIndex;

      if (commentEnd === -1) {
        break;
      }

      state.inHtmlComment = false;
      continue;
    }

    if (line.startsWith('<!--', index)) {
      state.inHtmlComment = true;
      continue;
    }

    if (line[index] === '\\' && /[\\`]/.test(line[index + 1] ?? '')) {
      index += 2;
      continue;
    }

    if (line[index] === '`') {
      let delimiterEnd = index + 1;

      while (line[delimiterEnd] === '`') {
        delimiterEnd += 1;
      }

      const backtickRuns = /`+/g;
      backtickRuns.lastIndex = delimiterEnd;
      let closingRun;
      while ((closingRun = backtickRuns.exec(line))) {
        if (closingRun[0].length === delimiterEnd - index) {
          maskRange(index, backtickRuns.lastIndex);
          break;
        }
      }

      index = closingRun ? backtickRuns.lastIndex : delimiterEnd;
      continue;
    }

    index += 1;
  }

  return masked.join('');
}

function isFencedCodeLine(line, state) {
  if (state.inHtmlComment) {
    return false;
  }

  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/s.exec(line);
  if (!match) {
    return state.fence !== null;
  }

  const [, delimiter, suffix] = match;
  if (state.fence) {
    if (
      delimiter[0] === state.fence[0] &&
      delimiter.length >= state.fence.length &&
      /^[ \t]*$/.test(suffix)
    ) {
      state.fence = null;
    }
    return true;
  }

  if (delimiter[0] === '`' && suffix.includes('`')) {
    return false;
  }

  state.fence = delimiter;
  return true;
}

export function getExplicitHtmlAnchorDefinitions(content, bodyStartLine = 1) {
  const lines = splitMarkdownLines(content);
  const maskedLines = [];
  const ignoredSyntaxState = { inHtmlComment: false, fence: null };

  for (const line of lines) {
    if (isFencedCodeLine(line, ignoredSyntaxState)) {
      maskedLines.push(' '.repeat(line.length));
      continue;
    }

    maskedLines.push(maskIgnoredMarkdownSyntax(line, ignoredSyntaxState));
  }

  const maskedContent = maskedLines.join('\n');

  const definitions = [];
  const openingTagPattern = /<([A-Za-z][\w:-]*)\b/g;

  for (const tagMatch of maskedContent.matchAll(openingTagPattern)) {
    const tagStart = tagMatch.index ?? 0;
    let quote = null;
    let tagEnd = -1;

    for (
      let index = tagStart + tagMatch[0].length;
      index < maskedContent.length;
      index += 1
    ) {
      const character = maskedContent[index];

      if (quote) {
        if (character === quote) {
          quote = null;
        }
        continue;
      }

      if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '>') {
        tagEnd = index;
        break;
      } else if (character === '<') {
        break;
      } else if (character === '\n' && maskedContent[index + 1] === '\n') {
        break;
      }
    }

    if (tagEnd === -1) {
      continue;
    }

    const tagText = maskedContent.slice(tagStart, tagEnd + 1);
    const attributePattern =
      /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
    attributePattern.lastIndex = tagMatch[0].length;

    for (
      let attributeMatch = attributePattern.exec(tagText);
      attributeMatch;
      attributeMatch = attributePattern.exec(tagText)
    ) {
      const attributeName = attributeMatch[1].toLowerCase();
      const quotedAnchor = attributeMatch[2] ?? attributeMatch[3];
      const unquotedAnchor = attributeMatch[4];
      const isExplicitAnchor =
        attributeName === 'id' ||
        (tagMatch[1].toLowerCase() === 'a' && attributeName === 'name');
      const anchor =
        quotedAnchor ??
        (tagMatch[1].toLowerCase() === 'a' && attributeName === 'name'
          ? unquotedAnchor
          : undefined);

      if (!isExplicitAnchor || anchor === undefined) {
        continue;
      }

      const attributeIndex =
        tagStart +
        (attributeMatch.index ?? 0) +
        attributeMatch[0].indexOf(attributeMatch[1]);
      const lineNumber = getLineNumberForIndex(
        maskedContent,
        attributeIndex,
        bodyStartLine,
      );

      definitions.push({
        anchor: decodeHTMLAttribute(anchor.trim()),
        attributeName,
        lineIndex: lineNumber - bodyStartLine,
        lineNumber,
      });
    }
  }

  return definitions.sort(
    (left, right) =>
      left.lineIndex - right.lineIndex || left.lineNumber - right.lineNumber,
  );
}

function getMarkdownHeadingDefinition(line, previousSetextHeading) {
  const atxHeadingMatch = line.match(/^#{1,6}\s+(.*?)\s*#*\s*$/);

  if (atxHeadingMatch) {
    return { lineOffset: 0, text: atxHeadingMatch[1] };
  }

  if (/^ {0,3}(?:=+|-+)\s*$/.test(line) && previousSetextHeading) {
    return { lineOffset: -1, text: previousSetextHeading };
  }

  return null;
}

function getSetextHeadingCandidate(line, syntaxMaskedLine, inHtmlComment) {
  const leadingSpaces = line.length - line.trimStart().length;

  if (
    inHtmlComment ||
    leadingSpaces > 3 ||
    syntaxMaskedLine.trim() === '' ||
    /^#{1,6}\s/.test(line) ||
    /^ {0,3}(?:=+|-+)\s*$/.test(line)
  ) {
    return null;
  }

  return line.trim();
}

function getMarkdownAnchorIndex(markdownPath, document) {
  if (document.anchorIndex) {
    return document.anchorIndex;
  }

  const { content, bodyStartLine } = document;
  const explicitAnchorDefinitions = getExplicitHtmlAnchorDefinitions(
    content,
    bodyStartLine,
  );
  const explicitDefinitionsByLine = new Map();

  for (const definition of explicitAnchorDefinitions) {
    const definitions =
      explicitDefinitionsByLine.get(definition.lineIndex) ?? [];
    definitions.push(definition);
    explicitDefinitionsByLine.set(definition.lineIndex, definitions);
  }

  const explicitDefinitionLines = new Map();
  const headingDefinitionLines = new Map();
  const slugCounts = new Map();
  const anchors = new Set();
  const errors = [];
  const lines = splitMarkdownLines(content);
  const ignoredSyntaxState = { inHtmlComment: false, fence: null };
  let previousSetextHeading = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isFencedCodeLine(line, ignoredSyntaxState)) {
      previousSetextHeading = null;
      continue;
    }

    const wasInHtmlComment = ignoredSyntaxState.inHtmlComment;
    const explicitAnchorLine = maskIgnoredMarkdownSyntax(
      line,
      ignoredSyntaxState,
    );
    const lineNumber = bodyStartLine + lineIndex;
    const headingDefinition = wasInHtmlComment
      ? null
      : getMarkdownHeadingDefinition(line, previousSetextHeading);

    if (headingDefinition) {
      const baseSlug = createMarkdownSlug(headingDefinition.text);

      if (baseSlug) {
        const nextCount = slugCounts.get(baseSlug) ?? 0;
        const uniqueSlug =
          nextCount === 0 ? baseSlug : `${baseSlug}-${nextCount}`;
        const explicitDefinitionLine = explicitDefinitionLines.get(uniqueSlug);
        const headingLineNumber = lineNumber + headingDefinition.lineOffset;

        slugCounts.set(baseSlug, nextCount + 1);
        headingDefinitionLines.set(uniqueSlug, headingLineNumber);
        anchors.add(uniqueSlug);

        if (explicitDefinitionLine !== undefined) {
          errors.push(
            `${path.relative(root, markdownPath)}:${headingLineNumber}: generated heading anchor ${JSON.stringify(uniqueSlug)} collides with explicit HTML anchor defined on line ${explicitDefinitionLine}`,
          );
        }
      }
    }

    for (const definition of explicitDefinitionsByLine.get(lineIndex) ?? []) {
      const {
        anchor,
        attributeName,
        lineNumber: explicitLineNumber,
      } = definition;

      if (!anchor) {
        errors.push(
          `${path.relative(root, markdownPath)}:${explicitLineNumber}: empty or whitespace-only explicit HTML anchor ${attributeName}`,
        );
        continue;
      }

      const firstDefinitionLine = explicitDefinitionLines.get(anchor);

      if (firstDefinitionLine !== undefined) {
        errors.push(
          `${path.relative(root, markdownPath)}:${explicitLineNumber}: duplicate explicit HTML anchor ${JSON.stringify(anchor)} (first defined on line ${firstDefinitionLine})`,
        );
        continue;
      }

      explicitDefinitionLines.set(anchor, explicitLineNumber);
      anchors.add(anchor);

      const headingDefinitionLine = headingDefinitionLines.get(anchor);
      if (headingDefinitionLine !== undefined) {
        errors.push(
          `${path.relative(root, markdownPath)}:${explicitLineNumber}: explicit HTML anchor ${JSON.stringify(anchor)} collides with generated heading anchor defined on line ${headingDefinitionLine}`,
        );
      }
    }

    previousSetextHeading = getSetextHeadingCandidate(
      line,
      explicitAnchorLine,
      wasInHtmlComment || ignoredSyntaxState.inHtmlComment,
    );
  }

  document.anchorIndex = { anchors, errors };
  return document.anchorIndex;
}

function* getProseMarkdownBlocks(content, bodyStartLine, tableLines) {
  const state = { inHtmlComment: false, fence: null };
  let blockLines = [];
  let maskedLines = [];
  let startLine = bodyStartLine;

  for (const [index, line] of splitMarkdownLines(content).entries()) {
    if (
      tableLines.has(bodyStartLine + index) ||
      isFencedCodeLine(line, state)
    ) {
      if (blockLines.length > 0) {
        yield {
          text: blockLines.join('\n'),
          masked: maskedLines.join('\n'),
          startLine,
        };
        blockLines = [];
        maskedLines = [];
      }
      startLine = bodyStartLine + index + 1;
      continue;
    }

    maskedLines.push(maskIgnoredMarkdownSyntax(line, state));
    blockLines.push(line);
  }

  if (blockLines.length > 0) {
    yield {
      text: blockLines.join('\n'),
      masked: maskedLines.join('\n'),
      startLine,
    };
  }
}

function isEscapedMarkdownPunctuation(text, index) {
  let backslashCount = 0;
  while (text[index - backslashCount - 1] === '\\') {
    backslashCount += 1;
  }
  return backslashCount % 2 === 1;
}

function getBareMarkdownDestinationEnd(text, start) {
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (/\s/.test(character)) {
      return depth === 0 ? index : -1;
    }

    if (
      character === '\\' &&
      index + 1 < text.length &&
      !/\s/.test(text[index + 1])
    ) {
      index += 1;
    } else if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      if (depth === 0) {
        return index;
      }
      depth -= 1;
    }
  }
  return -1;
}

function getMarkdownLinkDestination(text, openingEnd) {
  const leadingWhitespace = /^\s*/.exec(text.slice(openingEnd))[0];
  if (/\n[ \t]*\n/.test(leadingWhitespace)) {
    return null;
  }

  const start = openingEnd + leadingWhitespace.length;
  let rawTarget;
  let destinationEnd;

  if (text[start] === '<') {
    const match = angleBracketDestinationPattern.exec(text.slice(start));
    if (!match) {
      return null;
    }
    rawTarget = match[1];
    destinationEnd = start + match[0].length;
  } else {
    destinationEnd = getBareMarkdownDestinationEnd(text, start);
    if (destinationEnd === -1) {
      return null;
    }
    rawTarget = text.slice(start, destinationEnd);
  }

  const ending = markdownLinkEndPattern.exec(text.slice(destinationEnd));
  if (!ending || /\n[ \t]*\n/.test(ending[0])) {
    return null;
  }
  return { rawTarget, end: destinationEnd + ending[0].length };
}

function* getInlineLinkTargets(text, masked, startLine) {
  const linkPattern = new RegExp(markdownLinkStartPattern);
  let match;
  while ((match = linkPattern.exec(text))) {
    const labelEnd = match.index + 1 + match[1].length;
    const isImage =
      text[match.index - 1] === '!' &&
      !isEscapedMarkdownPunctuation(text, match.index - 1);
    if (
      masked[match.index] !== '[' ||
      masked[labelEnd] !== ']' ||
      isEscapedMarkdownPunctuation(text, match.index) ||
      isImage
    ) {
      // An ignored opening bracket can consume a later visible link's label.
      linkPattern.lastIndex = match.index + 1;
      continue;
    }

    const destination = getMarkdownLinkDestination(text, linkPattern.lastIndex);
    if (!destination) {
      continue;
    }

    linkPattern.lastIndex = destination.end;
    yield {
      rawTarget: destination.rawTarget,
      lineNumber: getLineNumberForIndex(text, match.index, startLine),
    };
  }
}

function getMarkdownTableAndReferenceTargets(content, bodyStartLine) {
  const links = [];
  const tableLines = new Set();
  // An aligned single-column table can omit pipes entirely.
  if (!content.includes(']:') && !/\||:-|-:/.test(content)) {
    return { links, tableLines };
  }

  const definitions = new Map();
  const usedIdentifiers = new Set();
  const cellsWithEscapedPipes = [];
  function collectReferences(node) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node);
    } else if (node.type === 'linkReference') {
      usedIdentifiers.add(node.identifier);
    } else if (node.type === 'table') {
      const firstLine = bodyStartLine + node.position.start.line - 1;
      const lastLine = bodyStartLine + node.position.end.line - 1;
      for (let line = firstLine; line <= lastLine; line += 1) {
        tableLines.add(line);
      }
      for (const row of node.children) {
        // The site renders only as many cells as there are header columns.
        row.children.slice(0, node.align.length).forEach(collectReferences);
      }
      return;
    } else if (node.type === 'tableCell' && node.children.length > 0) {
      const cell = content.slice(
        node.children[0].position.start.offset,
        node.children.at(-1).position.end.offset,
      );
      const line = bodyStartLine + node.position.start.line - 1;
      const masked = maskIgnoredMarkdownSyntax(cell, { inHtmlComment: false });
      for (const link of getInlineLinkTargets(cell, masked, line)) {
        links.push({
          ...link,
          target: decodeHTMLAttribute(
            unescapeLinkDestination(link.rawTarget.replaceAll('\\|', '|')),
          ),
        });
      }
      if (cell.includes('\\|')) {
        cellsWithEscapedPipes.push(cell.replaceAll('\\|', '|'));
        return;
      }
    }

    node.children?.forEach(collectReferences);
  }
  collectReferences(
    fromMarkdown(content, {
      extensions: [gfmTable()],
      mdastExtensions: [gfmTableFromMarkdown()],
    }),
  );

  if (cellsWithEscapedPipes.length > 0 && definitions.size > 0) {
    // The site unescapes pipes after splitting the row and before parsing its
    // inline content. Reparse those cells as prose with the original labels.
    const labels = [...definitions.keys()].map((label) => `[${label}]: <>`);
    for (const cell of cellsWithEscapedPipes) {
      const { children } = fromMarkdown(
        [...labels, '', `Cell ${cell}`].join('\n'),
      );
      collectReferences(children.at(-1));
    }
  }

  for (const [identifier, definition] of definitions) {
    if (usedIdentifiers.has(identifier)) {
      links.push({
        rawTarget: definition.url,
        target: definition.url,
        lineNumber: bodyStartLine + definition.position.start.line - 1,
      });
    }
  }
  return { links, tableLines };
}

export async function validateMarkdownLinks(markdownPath, targetPaths = null) {
  const markdownRaw = await readFile(markdownPath, 'utf8');
  const document = getMarkdownDocument(markdownPath, markdownRaw);
  const { content, bodyStartLine } = document;
  const errors = targetPaths
    ? []
    : [...getMarkdownAnchorIndex(markdownPath, document).errors];

  const { links, tableLines } = getMarkdownTableAndReferenceTargets(
    content,
    bodyStartLine,
  );
  for (const { text, masked, startLine } of getProseMarkdownBlocks(
    content,
    bodyStartLine,
    tableLines,
  )) {
    for (const link of getInlineLinkTargets(text, masked, startLine)) {
      links.push(link);
    }
  }
  links.sort((left, right) => left.lineNumber - right.lineNumber);

  for (const {
    rawTarget,
    lineNumber,
    target = decodeHTMLAttribute(unescapeLinkDestination(rawTarget)),
  } of links) {
    if (!target || shouldSkipLink(target)) {
      continue;
    }

    const normalizedTarget = normalizeLinkTarget(target);
    const decodedTarget = decodeLinkPath(normalizedTarget);

    if (decodedTarget === null) {
      if (targetPaths) {
        continue;
      }

      errors.push(
        `${path.relative(root, markdownPath)}:${lineNumber}: malformed percent-encoding in local path ${JSON.stringify(rawTarget)} (path ${JSON.stringify(normalizedTarget)})`,
      );
      continue;
    }

    const resolvedTarget = decodedTarget
      ? resolveRepoPath(markdownPath, decodedTarget)
      : markdownPath;

    if (targetPaths && !targetPaths.has(resolvedTarget)) {
      continue;
    }

    const targetStats = await getPathStats(resolvedTarget);
    if (
      !targetStats ||
      (decodedTarget.endsWith('/') && !targetStats.isDirectory())
    ) {
      errors.push(
        `${path.relative(root, markdownPath)}:${lineNumber}: broken local link ${JSON.stringify(rawTarget)}`,
      );
      continue;
    }

    const fragment = extractLinkFragment(target);
    const shouldValidateFragment =
      fragment.length > 0 &&
      targetStats.isFile() &&
      (!decodedTarget || path.extname(resolvedTarget).toLowerCase() === '.md');

    if (!shouldValidateFragment) {
      continue;
    }

    const decodedFragment = decodeLinkFragment(fragment);

    if (decodedFragment === null) {
      errors.push(
        `${path.relative(root, markdownPath)}:${lineNumber}: malformed percent-encoding in local anchor ${JSON.stringify(rawTarget)} (fragment #${fragment})`,
      );
      continue;
    }

    const targetDocument =
      resolvedTarget === markdownPath
        ? document
        : getMarkdownDocument(
            resolvedTarget,
            await readFile(resolvedTarget, 'utf8'),
          );
    const { anchors } = getMarkdownAnchorIndex(resolvedTarget, targetDocument);

    if (!anchors.has(decodedFragment)) {
      const suggestedAnchors = getNearestAnchorSuggestions(
        decodedFragment,
        anchors,
      );
      const suggestionSuffix = formatNearestAnchorSuggestions(suggestedAnchors);

      errors.push(
        `${path.relative(root, markdownPath)}:${lineNumber}: broken local anchor ${JSON.stringify(rawTarget)} (missing #${decodedFragment}${suggestionSuffix})`,
      );
    }
  }

  return errors;
}

async function validateSkillIconPath(skillDir, agentMetadataPath, iconPath) {
  const normalizedIconPath = iconPath.trim();

  if (normalizedIconPath.length === 0) {
    fail(
      `${path.relative(root, agentMetadataPath)}: interface.icon must not be empty`,
    );
  }

  if (/^(https?:)?\/\//.test(normalizedIconPath)) {
    fail(
      `${path.relative(root, agentMetadataPath)}: interface.icon must reference a repo asset, not a remote URL`,
    );
  }

  const resolvedIconPath = normalizedIconPath.startsWith('/')
    ? path.join(root, normalizedIconPath.slice(1))
    : path.resolve(skillDir, normalizedIconPath);

  if (!(await pathExists(resolvedIconPath))) {
    fail(
      `${path.relative(root, agentMetadataPath)}: interface.icon points to missing asset ${JSON.stringify(iconPath)}`,
    );
  }

  const extension = path.extname(resolvedIconPath).toLowerCase();
  const allowedExtensions = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp']);

  if (!allowedExtensions.has(extension)) {
    fail(
      `${path.relative(root, agentMetadataPath)}: interface.icon must point to ${Array.from(allowedExtensions).join(', ')}`,
    );
  }
}

function parseGitStatusPaths(statusOutput) {
  return new Set(
    statusOutput
      .split('\0')
      .filter(Boolean)
      .map((entry) => entry.slice(3)),
  );
}

async function getChangedRepoPaths() {
  let stdout = '';

  try {
    ({ stdout } = await execFile(
      'git',
      [
        'status',
        '--porcelain',
        '-z',
        '--no-renames',
        '--untracked-files=all',
        '--',
        '.',
      ],
      {
        cwd: root,
      },
    ));
  } catch (error) {
    fail(`Unable to inspect changed files via git: ${error.message}`);
  }

  return parseGitStatusPaths(stdout);
}

async function getDiffRepoPaths(base) {
  let stdout = '';

  try {
    ({ stdout } = await execFile(
      'git',
      [
        'diff',
        ...(base ? [base, 'HEAD'] : ['--cached']),
        '--name-only',
        '-z',
        '--no-renames',
        '--',
        '.',
      ],
      {
        cwd: root,
      },
    ));
  } catch (error) {
    fail(
      `Unable to inspect ${base ? 'committed changes' : 'staged files'} via git: ${error.message}`,
    );
  }

  return new Set(stdout.split('\0').filter(Boolean));
}

function isWithinRepoSubtree(repoPath, subtreePath) {
  return repoPath === subtreePath || repoPath.startsWith(`${subtreePath}/`);
}

async function expandTrackedMarkdownDirectory(repoPath, absolutePath) {
  if (
    !isWithinRepoSubtree(repoPath, 'docs') &&
    !isWithinRepoSubtree(repoPath, 'skills/shared/references')
  ) {
    return null;
  }

  const markdownFiles = await listMarkdownFiles(absolutePath);
  return markdownFiles.map((markdownPath) =>
    path.relative(root, markdownPath).replace(/\\/g, '/'),
  );
}

function shouldValidateAllSkillsForPath(changedPath) {
  return (
    changedPath.startsWith('skills/shared/schemas/') ||
    fullSkillValidationTriggers.some(
      (triggerPath) => changedPath === triggerPath,
    )
  );
}

async function getRepoPathsFromCli(paths) {
  const repoPaths = new Set();

  for (const candidatePath of paths
    .map((item) => item.trim())
    .filter(Boolean)) {
    const absolutePath = path.resolve(root, candidatePath);
    const relativePath = path.relative(root, absolutePath);

    if (relativePath.startsWith('..')) {
      fail(
        `Path ${JSON.stringify(candidatePath)} is outside the repository root`,
      );
    }

    const normalizedPath = relativePath.replace(/\\/g, '/');

    if (!(await pathExists(absolutePath))) {
      repoPaths.add(normalizedPath);
      continue;
    }

    const absolutePathStats = await stat(absolutePath);

    if (!absolutePathStats.isDirectory()) {
      repoPaths.add(normalizedPath);
      continue;
    }

    const expandedMarkdownPaths = await expandTrackedMarkdownDirectory(
      normalizedPath,
      absolutePath,
    );

    if (expandedMarkdownPaths && expandedMarkdownPaths.length > 0) {
      expandedMarkdownPaths.forEach((repoPath) => repoPaths.add(repoPath));
      continue;
    }

    repoPaths.add(normalizedPath);
  }

  return repoPaths;
}

async function getValidationInputPaths(cliOptions) {
  if (cliOptions.paths.length > 0) {
    return getRepoPathsFromCli(cliOptions.paths);
  }

  if (cliOptions.staged || cliOptions.base) {
    return getDiffRepoPaths(cliOptions.base);
  }

  if (cliOptions.changed) {
    return getChangedRepoPaths();
  }

  return null;
}

function collectMarkdownDocsWithin(basePath, repoPaths) {
  const matchedDocs = new Set();
  const normalizedBasePath = `${basePath.replace(/\\/g, '/')}/`;

  for (const repoPath of repoPaths) {
    if (repoPath === basePath && repoPath.endsWith('.md')) {
      matchedDocs.add(path.join(root, repoPath));
      continue;
    }

    if (repoPath.startsWith(normalizedBasePath) && repoPath.endsWith('.md')) {
      matchedDocs.add(path.join(root, repoPath));
    }
  }

  return matchedDocs;
}

function isSkillPath(repoPath) {
  if (!repoPath.startsWith('skills/')) {
    return false;
  }

  const [, skillName] = repoPath.split('/');
  return Boolean(skillName) && skillName !== 'shared';
}

function isRepositoryMarkdownPath(repoPath) {
  return (
    repoPath === 'README.md' ||
    (repoPath.startsWith('docs/') && repoPath.endsWith('.md')) ||
    (repoPath.startsWith('skills/shared/references/') &&
      repoPath.endsWith('.md'))
  );
}

async function classifyCliSelection(repoPaths) {
  const ignoredMarkdownPaths = [];
  const ignoredNonMarkdownPaths = [];
  const unmatchedPaths = [];

  for (const repoPath of [...repoPaths].sort()) {
    if (isSkillPath(repoPath) || isRepositoryMarkdownPath(repoPath)) {
      continue;
    }

    const absolutePath = path.join(root, repoPath);

    if (!(await pathExists(absolutePath))) {
      unmatchedPaths.push(repoPath);
      continue;
    }

    if (repoPath.endsWith('.md')) {
      ignoredMarkdownPaths.push(repoPath);
      continue;
    }

    ignoredNonMarkdownPaths.push(repoPath);
  }

  return {
    ignoredMarkdownPaths,
    ignoredNonMarkdownPaths,
    unmatchedPaths,
  };
}

function formatSelectedPathDiagnostics({
  ignoredMarkdownPaths,
  ignoredNonMarkdownPaths,
  unmatchedPaths,
}) {
  const formatPathList = (paths) => {
    const maxVisiblePaths = 5;

    if (paths.length <= maxVisiblePaths) {
      return paths.join(', ');
    }

    const remainingCount = paths.length - maxVisiblePaths;
    return `${paths.slice(0, maxVisiblePaths).join(', ')}, ... (+${remainingCount} more)`;
  };
  const details = [];

  if (ignoredNonMarkdownPaths.length > 0) {
    details.push(
      `ignored existing non-markdown path(s): ${formatPathList(ignoredNonMarkdownPaths)}`,
    );
  }

  if (ignoredMarkdownPaths.length > 0) {
    details.push(
      `ignored existing markdown path(s) outside tracked docs: ${formatPathList(ignoredMarkdownPaths)}`,
    );
  }

  if (unmatchedPaths.length > 0) {
    details.push(`unmatched path(s): ${formatPathList(unmatchedPaths)}`);
  }

  return details.length > 0 ? `${details.join('; ')}.` : null;
}

function groupMarkdownErrorsBySource(errors) {
  const groupedErrors = [];
  const groupBySource = new Map();

  for (const error of errors) {
    const separatorIndex = error.indexOf(':');
    const sourcePath =
      separatorIndex === -1 ? '' : error.slice(0, separatorIndex);
    const existingGroup = groupBySource.get(sourcePath);

    if (existingGroup) {
      existingGroup.push(error);
      continue;
    }

    const newGroup = [error];
    groupBySource.set(sourcePath, newGroup);
    groupedErrors.push(newGroup);
  }

  return groupedErrors;
}

function formatTruncatedMarkdownGroupSummaries(
  hiddenErrorsBySource,
  maxVisibleSources,
) {
  if (hiddenErrorsBySource.length === 0) {
    return null;
  }

  const visibleSources =
    maxVisibleSources === 0
      ? hiddenErrorsBySource
      : hiddenErrorsBySource.slice(0, maxVisibleSources);
  const remainingSourceCount =
    hiddenErrorsBySource.length - visibleSources.length;
  const sourceSummary = visibleSources
    .map(({ sourcePath, count }) => `${sourcePath || '<unknown>'} (+${count})`)
    .join(', ');
  const truncatedSuffix =
    remainingSourceCount > 0
      ? `, ... (+${remainingSourceCount} more file(s))`
      : '';
  const limitLabel =
    maxVisibleSources === 0
      ? 'showing all hidden source files'
      : `showing up to ${maxVisibleSources} hidden source file(s)`;

  return `... hidden markdown validation errors by file (${limitLabel}): ${sourceSummary}${truncatedSuffix}.`;
}

function formatMarkdownErrors(
  errors,
  maxReportedMarkdownErrors,
  maxReportedHiddenMarkdownSources,
) {
  if (
    maxReportedMarkdownErrors === 0 ||
    errors.length <= maxReportedMarkdownErrors
  ) {
    return errors.join('\n');
  }

  const visibleErrors = [];
  const groupedErrors = groupMarkdownErrorsBySource(errors);

  for (const group of groupedErrors) {
    if (
      visibleErrors.length === 0 &&
      group.length > maxReportedMarkdownErrors
    ) {
      visibleErrors.push(...group.slice(0, maxReportedMarkdownErrors));
      break;
    }

    if (visibleErrors.length + group.length > maxReportedMarkdownErrors) {
      break;
    }

    visibleErrors.push(...group);
  }

  const remainingCount = errors.length - visibleErrors.length;
  const hiddenErrorsBySource = groupedErrors
    .map((group) => {
      const hiddenCount = group.filter(
        (error) => !visibleErrors.includes(error),
      ).length;
      return {
        count: hiddenCount,
        sourcePath: group[0]?.split(':', 1)[0] ?? '',
      };
    })
    .filter(({ count }) => count > 0);
  const hiddenGroupSummary = formatTruncatedMarkdownGroupSummaries(
    hiddenErrorsBySource,
    maxReportedHiddenMarkdownSources,
  );

  return [
    ...visibleErrors,
    `... truncated ${remainingCount} additional markdown validation error(s).`,
    ...(hiddenGroupSummary ? [hiddenGroupSummary] : []),
  ].join('\n');
}

async function resolveValidationTargets(allSkillDirs, cliOptions) {
  const changedRepoPaths = await getValidationInputPaths(cliOptions);

  if (!changedRepoPaths) {
    return {
      changedRepoPaths: null,
      noOpMessage: null,
      repositoryMarkdownPaths: null,
      skillDirsToValidate: allSkillDirs,
    };
  }

  const selectedPathDiagnostics =
    cliOptions.paths.length > 0
      ? await classifyCliSelection(changedRepoPaths)
      : null;
  const changedSkillNames = new Set();
  let validateAllSkills = false;

  for (const changedPath of changedRepoPaths) {
    if (shouldValidateAllSkillsForPath(changedPath)) {
      validateAllSkills = true;
      break;
    }

    if (!changedPath.startsWith('skills/')) {
      continue;
    }

    const [, skillName] = changedPath.split('/');

    if (skillName && skillName !== 'shared') {
      changedSkillNames.add(skillName);
    }
  }

  let repositoryMarkdownPaths;

  if (validateAllSkills) {
    repositoryMarkdownPaths = null;
  } else {
    repositoryMarkdownPaths = new Set();

    for (const documentPath of documentPaths) {
      if (!(await pathExists(documentPath))) {
        continue;
      }

      const repoDocumentPath = path
        .relative(root, documentPath)
        .replace(/\\/g, '/');
      const documentStats = await stat(documentPath);

      if (documentStats.isDirectory()) {
        for (const markdownPath of collectMarkdownDocsWithin(
          repoDocumentPath,
          changedRepoPaths,
        )) {
          if (await pathExists(markdownPath)) {
            repositoryMarkdownPaths.add(markdownPath);
          }
        }
        continue;
      }

      if (changedRepoPaths.has(repoDocumentPath)) {
        repositoryMarkdownPaths.add(documentPath);
      }
    }
  }

  if (validateAllSkills) {
    console.log(
      'Shared validation inputs changed; validating all skill folders.',
    );
    return {
      changedRepoPaths,
      noOpMessage: null,
      repositoryMarkdownPaths,
      skillDirsToValidate: allSkillDirs,
    };
  }

  if (changedSkillNames.size === 0) {
    if (repositoryMarkdownPaths.size === 0) {
      if (cliOptions.paths.length > 0) {
        const noOpReason = selectedPathDiagnostics
          ? formatSelectedPathDiagnostics(selectedPathDiagnostics)
          : null;

        return {
          changedRepoPaths,
          noOpMessage: noOpReason
            ? `No skill folders or repository markdown docs matched the selected --paths input; nothing to validate (${noOpReason})`
            : 'No skill folders or repository markdown docs matched the selected --paths input; nothing to validate.',
          repositoryMarkdownPaths,
          skillDirsToValidate: [],
        };
      }

      return {
        changedRepoPaths,
        noOpMessage:
          'No changed skill folders or tracked repository markdown docs detected; nothing to validate.',
        repositoryMarkdownPaths,
        skillDirsToValidate: [],
      };
    } else {
      if (selectedPathDiagnostics) {
        const scopedSelectionMessage = formatSelectedPathDiagnostics(
          selectedPathDiagnostics,
        );

        if (scopedSelectionMessage) {
          console.log(
            `Additional --paths selection details: ${scopedSelectionMessage}`,
          );
        }
      }

      console.log(
        'No changed skill folders detected; validating changed repository markdown links only.',
      );
    }

    return {
      changedRepoPaths,
      noOpMessage: null,
      repositoryMarkdownPaths,
      skillDirsToValidate: [],
    };
  }

  if (selectedPathDiagnostics) {
    const scopedSelectionMessage = formatSelectedPathDiagnostics(
      selectedPathDiagnostics,
    );

    if (scopedSelectionMessage) {
      console.log(
        `Additional --paths selection details: ${scopedSelectionMessage}`,
      );
    }
  }

  return {
    changedRepoPaths,
    noOpMessage: null,
    repositoryMarkdownPaths,
    skillDirsToValidate: allSkillDirs.filter((skillDir) =>
      changedSkillNames.has(path.basename(skillDir)),
    ),
  };
}

async function listRepositoryMarkdownFiles() {
  const markdownFiles = [];

  for (const documentPath of documentPaths) {
    if (!(await pathExists(documentPath))) {
      continue;
    }

    if ((await stat(documentPath)).isDirectory()) {
      markdownFiles.push(...(await listMarkdownFiles(documentPath)));
    } else {
      markdownFiles.push(documentPath);
    }
  }

  return markdownFiles;
}

function getSkillMarkdownPaths(skillDir) {
  return [
    path.join(skillDir, 'SKILL.md'),
    path.join(skillDir, 'references', 'integration-notes.md'),
  ];
}

async function validateInboundMarkdownLinks(
  changedRepoPaths,
  repositoryMarkdownPaths,
  skillDirs,
  skillDirsToValidate,
) {
  const targetPaths = new Set();
  for (const repoPath of changedRepoPaths) {
    const targetPath = path.join(root, repoPath);
    if (path.extname(targetPath).toLowerCase() === '.md') {
      targetPaths.add(targetPath);
    }

    // Git reports removed files, including the last file in a directory.
    for (
      let missingPath = targetPath;
      missingPath !== root && !(await pathExists(missingPath));
      missingPath = path.dirname(missingPath)
    ) {
      targetPaths.add(missingPath);
    }
  }

  if (targetPaths.size === 0) {
    return [];
  }

  const sourcePaths = [
    ...(await listRepositoryMarkdownFiles()).filter(
      (markdownPath) => !repositoryMarkdownPaths.has(markdownPath),
    ),
    ...skillDirs
      .filter((skillDir) => !skillDirsToValidate.includes(skillDir))
      .flatMap(getSkillMarkdownPaths),
  ];
  const errors = [];

  for (const markdownPath of sourcePaths.sort()) {
    if (await pathExists(markdownPath)) {
      errors.push(...(await validateMarkdownLinks(markdownPath, targetPaths)));
    }
  }

  return errors;
}

async function validateRepositoryDocs(markdownPaths) {
  const markdownFiles = markdownPaths
    ? [...markdownPaths]
    : await listRepositoryMarkdownFiles();
  const errors = [];

  for (const markdownPath of markdownFiles.sort()) {
    errors.push(...(await validateMarkdownLinks(markdownPath)));
  }

  return errors;
}

async function validateSkillDir(skillDir) {
  const skillName = path.basename(skillDir);
  const schemaPath = path.join(skillDir, 'schemas', 'output.schema.json');
  const examplePath = path.join(skillDir, 'examples', 'output.json');
  const [skillPath, referenceNotesPath] = getSkillMarkdownPaths(skillDir);
  const agentMetadataPath = path.join(skillDir, 'agents', 'openai.yaml');
  const referencesDir = path.join(skillDir, 'references');

  await ensureExists(skillPath);
  await ensureExists(schemaPath);
  await ensureExists(examplePath);
  await ensureExists(agentMetadataPath);
  await ensureExists(referencesDir);
  await ensureExists(referenceNotesPath);
  await ensureExists(agentMetadataSchemaPath);

  const [
    schemaRaw,
    exampleRaw,
    skillRaw,
    agentMetadataRaw,
    agentMetadataSchemaRaw,
  ] = await Promise.all([
    readFile(schemaPath, 'utf8'),
    readFile(examplePath, 'utf8'),
    readFile(skillPath, 'utf8'),
    readFile(agentMetadataPath, 'utf8'),
    readFile(agentMetadataSchemaPath, 'utf8'),
  ]);

  const schema = JSON.parse(schemaRaw);
  const example = JSON.parse(exampleRaw);
  const agentMetadataSchema = JSON.parse(agentMetadataSchemaRaw);
  const agentMetadata = parseYamlDocument(agentMetadataRaw, agentMetadataPath);

  validateValue(example, schema, `${skillName}.output`);
  validateValue(agentMetadata, agentMetadataSchema, `${skillName}.agent`);
  const markdownErrors = [
    ...(await validateMarkdownLinks(skillPath)),
    ...(await validateMarkdownLinks(referenceNotesPath)),
  ];

  if (!skillRaw.includes('schemas/output.schema.json')) {
    fail(
      `${path.relative(root, skillPath)}: missing bundled resource reference to schemas/output.schema.json`,
    );
  }

  if (!skillRaw.includes('examples/output.json')) {
    fail(
      `${path.relative(root, skillPath)}: missing bundled resource reference to examples/output.json`,
    );
  }

  if (!skillRaw.includes('references/integration-notes.md')) {
    fail(
      `${path.relative(root, skillPath)}: missing bundled resource reference to references/integration-notes.md`,
    );
  }

  if (agentMetadata.name !== skillName) {
    fail(
      `${path.relative(root, agentMetadataPath)}: expected name ${JSON.stringify(skillName)}`,
    );
  }

  if (!agentMetadata.interface.default_prompt.includes(`$${skillName}`)) {
    fail(
      `${path.relative(root, agentMetadataPath)}: interface.default_prompt must mention $${skillName} for discoverability`,
    );
  }

  if (agentMetadata.interface.icon) {
    await validateSkillIconPath(
      skillDir,
      agentMetadataPath,
      agentMetadata.interface.icon,
    );
  }

  return markdownErrors;
}

async function main() {
  const cliOptions = parseCliArgs(process.argv.slice(2));
  const skillDirs = await listSkillDirs(skillsDir);
  const markdownErrorLimit = resolveMarkdownErrorLimit(
    cliOptions.markdownErrorLimit,
  );
  const hiddenMarkdownFileLimit = resolveHiddenMarkdownFileLimit(
    cliOptions.markdownHiddenFileLimit,
  );
  const markdownErrors = [];

  if (skillDirs.length === 0) {
    fail('No skill directories found.');
  }

  const {
    changedRepoPaths,
    skillDirsToValidate,
    repositoryMarkdownPaths,
    noOpMessage,
  } = await resolveValidationTargets(skillDirs, cliOptions);

  for (const skillDir of skillDirsToValidate) {
    markdownErrors.push(...(await validateSkillDir(skillDir)));
  }

  markdownErrors.push(
    ...(await validateRepositoryDocs(repositoryMarkdownPaths)),
  );

  if (repositoryMarkdownPaths && cliOptions.paths.length === 0) {
    markdownErrors.push(
      ...(await validateInboundMarkdownLinks(
        changedRepoPaths,
        repositoryMarkdownPaths,
        skillDirs,
        skillDirsToValidate,
      )),
    );
  }

  if (markdownErrors.length > 0) {
    fail(
      formatMarkdownErrors(
        markdownErrors,
        markdownErrorLimit,
        hiddenMarkdownFileLimit,
      ),
    );
  }

  if (noOpMessage) {
    console.log(noOpMessage);
    return;
  }

  const markdownScopeLabel = repositoryMarkdownPaths
    ? 'changed repository markdown links'
    : 'repository markdown links';
  console.log(
    `Validated ${skillDirsToValidate.length} skill example contract(s) and ${markdownScopeLabel}.`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
