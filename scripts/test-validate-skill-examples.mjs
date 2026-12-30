import { execFile as execFileCallback } from 'child_process';
import assert from 'assert/strict';
import { mkdtemp, mkdir, cp, readFile, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import {
  getExplicitHtmlAnchorDefinitions,
  getNearestAnchorSuggestions,
  validateMarkdownLinks,
} from './validate-skill-examples.mjs';
import { renderMarkdown } from '../src/utils/render-markdown.mjs';

const execFile = promisify(execFileCallback);
const repoRoot = process.cwd();
const validatorPath = path.join(
  repoRoot,
  'scripts',
  'validate-skill-examples.mjs',
);
const fixturesRoot = path.join(
  repoRoot,
  'scripts',
  'fixtures',
  'skill-validator',
);

async function runCase(
  caseName,
  { args = [], env = {}, expectSuccess, expectedText, mutate },
) {
  let fixtureRoot = path.join(fixturesRoot, caseName);

  if (mutate) {
    const tempRoot = await mkdtemp(
      path.join(os.tmpdir(), `skill-validator-${caseName}-`),
    );
    await cp(fixtureRoot, tempRoot, { recursive: true });
    await mutate(tempRoot);
    fixtureRoot = tempRoot;
  }

  try {
    const { stdout, stderr } = await execFile(
      'node',
      [validatorPath, ...args],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          ...env,
          SKILL_VALIDATOR_ROOT: fixtureRoot,
        },
      },
    );

    if (!expectSuccess) {
      throw new Error(
        `Expected ${caseName} to fail, but it succeeded.\n${stdout}\n${stderr}`,
      );
    }

    if (expectedText) {
      assert.match(`${stdout}\n${stderr}`, expectedText);
    }
  } catch (error) {
    if (expectSuccess) {
      throw error;
    }

    const combinedOutput = `${error.stdout ?? ''}\n${error.stderr ?? ''}`;
    assert.notEqual(
      error.code,
      0,
      `${caseName} should exit with a non-zero code`,
    );
    assert.match(combinedOutput, expectedText);
  }
}

async function initFixtureGitRepo(caseName) {
  const fixtureRoot = path.join(fixturesRoot, caseName);
  const tempRoot = await mkdtemp(
    path.join(os.tmpdir(), `skill-validator-${caseName}-`),
  );

  await cp(fixtureRoot, tempRoot, { recursive: true });
  await execFile('git', ['init'], { cwd: tempRoot });
  await execFile('git', ['config', 'user.name', 'Codex Test'], {
    cwd: tempRoot,
  });
  await execFile('git', ['config', 'user.email', 'codex@example.com'], {
    cwd: tempRoot,
  });
  await execFile('git', ['add', '.'], { cwd: tempRoot });
  await execFile('git', ['commit', '-m', 'Initial fixture state'], {
    cwd: tempRoot,
  });

  return tempRoot;
}

async function runGitCase({
  caseName,
  args = [],
  mutate,
  expectSuccess = true,
  expectedText,
}) {
  const fixtureRoot = await initFixtureGitRepo(caseName);

  try {
    await mutate?.(fixtureRoot);
    const run = () =>
      execFile('node', [validatorPath, ...args], {
        cwd: repoRoot,
        env: {
          ...process.env,
          SKILL_VALIDATOR_ROOT: fixtureRoot,
        },
      });

    if (expectSuccess) {
      const { stdout, stderr } = await run();
      assert.match(`${stdout}\n${stderr}`, expectedText);
    } else {
      await assert.rejects(run, ({ code, stderr }) => {
        assert.equal(code, 1);
        assert.match(stderr, expectedText);
        return true;
      });
    }
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
}

async function main() {
  const cacheFixtureRoot = await mkdtemp(
    path.join(os.tmpdir(), 'skill-validator-anchor-cache-'),
  );
  const cacheFixturePath = path.join(cacheFixtureRoot, 'cache.md');

  try {
    const otherDocuments = ['source-one.md', 'source-two.md'].map((name) =>
      path.join(cacheFixtureRoot, name),
    );
    await Promise.all(
      otherDocuments.map((file) => writeFile(file, '[Jump](cache.md#alpha)\n')),
    );

    await writeFile(cacheFixturePath, '# Alpha\n\n[Jump](#alpha)\n');
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), []);
    for (const file of otherDocuments) {
      assert.deepEqual(await validateMarkdownLinks(file), []);
    }

    await writeFile(cacheFixturePath, '# Bravo\n\n[Jump](#bravo)\n');
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), []);
    for (const file of otherDocuments) {
      assert.deepEqual(await validateMarkdownLinks(file), [
        `${path.relative(repoRoot, file)}:1: broken local anchor "cache.md#alpha" (missing #alpha)`,
      ]);
    }

    await writeFile(cacheFixturePath, '# Alpha\n\n[Jump](#alpha)\n');
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), []);

    await writeFile(
      cacheFixturePath,
      '---\r\ntitle: Guide\r---\rVisible Guide\n=============\r\n\r[Visible](#visible-guide)\r[Missing](#missing)\n',
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${path.relative(repoRoot, cacheFixturePath)}:8: broken local anchor "#missing" (missing #missing)`,
    ]);

    const duplicateAnchors = '<div id="guide"></div>\n\n# Guide\n';
    const cachePathLabel = path.relative(repoRoot, cacheFixturePath);
    await writeFile(
      cacheFixturePath,
      `---\ntitle: Guide\n---\n${duplicateAnchors}`,
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:6: generated heading anchor "guide" collides with explicit HTML anchor defined on line 4`,
    ]);
    await writeFile(
      cacheFixturePath,
      `---\ntitle: Guide\ntags: []\n---\n${duplicateAnchors}`,
    );
    const updatedDiagnostics = [
      `${cachePathLabel}:7: generated heading anchor "guide" collides with explicit HTML anchor defined on line 5`,
    ];
    assert.deepEqual(
      await validateMarkdownLinks(cacheFixturePath),
      updatedDiagnostics,
    );
    assert.deepEqual(
      await validateMarkdownLinks(cacheFixturePath),
      updatedDiagnostics,
    );

    await writeFile(
      cacheFixturePath,
      '<!--\n# Hidden Guide\n-->\n\n<div id="hidden-guide"></div>\n\n[Jump](#hidden-guide)\n',
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), []);

    await writeFile(
      cacheFixturePath,
      '<!--\n# Hidden Guide\n-->\n\n[Jump](#hidden-guide)\n',
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${path.relative(repoRoot, cacheFixturePath)}:5: broken local anchor "#hidden-guide" (missing #hidden-guide)`,
    ]);

    await writeFile(path.join(cacheFixtureRoot, 'Guide #100%.md'), '# Guide\n');
    await writeFile(
      cacheFixturePath,
      '[Valid](Guide%20%23100%25.md#guide)\n[Bad path](Guide%ZZ.md)\n[Bad fragment](Guide%20%23100%25.md#%ZZ)\n',
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:2: malformed percent-encoding in local path "Guide%ZZ.md" (path "Guide%ZZ.md")`,
      `${cachePathLabel}:3: malformed percent-encoding in local anchor "Guide%20%23100%25.md#%ZZ" (fragment #%ZZ)`,
    ]);

    const fencedMarkdown = [
      '  ````markdown',
      '```',
      '~~~~',
      '```` with-trailing-text',
      '    ````',
      '# Hidden ATX',
      'Hidden Setext',
      '-------------',
      '<div id="visible-heading"></div>',
      '<div id="hidden-html"></div>',
      '   `````  \t',
      '',
      ' ~~~ example`info',
      '<div id="hidden-tilde"></div>',
      ' ~~~',
      '',
      '    ```',
      '',
      '```invalid`info',
      '',
      '# Visible Heading',
      '<div id="visible-html"></div>',
      '',
      '[Visible heading](#visible-heading) [Visible HTML](#visible-html)',
      '[Hidden ATX](#hidden-atx) [Hidden Setext](#hidden-setext)',
      '[Hidden HTML](#hidden-html) [Hidden tilde](#hidden-tilde)',
      '',
      '```',
      '<div id="hidden-unclosed"></div>',
    ].join('\n');
    assert.deepEqual(getExplicitHtmlAnchorDefinitions(fencedMarkdown), [
      {
        anchor: 'visible-html',
        attributeName: 'id',
        lineIndex: 21,
        lineNumber: 22,
      },
    ]);
    await writeFile(cacheFixturePath, fencedMarkdown);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:25: broken local anchor "#hidden-atx" (missing #hidden-atx)`,
      `${cachePathLabel}:25: broken local anchor "#hidden-setext" (missing #hidden-setext)`,
      `${cachePathLabel}:26: broken local anchor "#hidden-html" (missing #hidden-html)`,
      `${cachePathLabel}:26: broken local anchor "#hidden-tilde" (missing #hidden-tilde)`,
    ]);

    await writeFile(
      cacheFixturePath,
      [
        '---\r\n',
        'title: Fixture\r\n',
        '---\r',
        '[Visible before](before.md)\n',
        '  ````markdown\r\n',
        '```\n',
        '```` trailing text\n',
        '[Example](missing.md)\r',
        '   ````` \t\n',
        '[Visible label\n',
        'on two lines](after.md)\r\n',
        '<!--\n',
        '```\n',
        '-->\n',
        '[Visible after comment](comment.md)\n',
        '~~~markdown\r',
        '[Unclosed example](#missing-anchor)\n',
      ].join(''),
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:4: broken local link "before.md"`,
      `${cachePathLabel}:10: broken local link "after.md"`,
      `${cachePathLabel}:15: broken local link "comment.md"`,
    ]);

    await writeFile(
      cacheFixturePath,
      [
        '---\r\ntitle: Fixture\r\n---\r',
        '`[Example](inline.md)` [Visible `command`](first.md)\n',
        '<!-- [Example](comment.md)\r',
        '```\n',
        '[Still a comment](second-comment.md) --> [Visible](second.md)\r\n',
        '`` longer code ``` [Still code](long-code.md) `` [Visible](third.md)\n',
        '`` unmatched delimiter [Visible](fourth.md)\r',
        '\\` escaped delimiter [Visible](fifth.md)\n',
        '`[unfinished` [Visible](sixth.md)\n',
        '[Visible](literal`backticks`.md)\n',
        '[unfinished <!-- ](comment-end.md) --> [Visible](seventh.md)\n',
        String.raw`\[Example](literal.md) [Visible](eighth.md)` + '\n',
        String.raw`\\[Visible](ninth.md) \![Visible](tenth.md) ![Image](image.md)` +
          '\n',
        String.raw`[Visible \](inside label)](eleventh.md)` + '\n',
      ].join(''),
    );
    const visibleLinkDiagnostics = [
      `${cachePathLabel}:4: broken local link "first.md"`,
      `${cachePathLabel}:7: broken local link "second.md"`,
      `${cachePathLabel}:8: broken local link "third.md"`,
      `${cachePathLabel}:9: broken local link "fourth.md"`,
      `${cachePathLabel}:10: broken local link "fifth.md"`,
      `${cachePathLabel}:11: broken local link "sixth.md"`,
      `${cachePathLabel}:12: broken local link "literal\`backticks\`.md"`,
      `${cachePathLabel}:13: broken local link "seventh.md"`,
      `${cachePathLabel}:14: broken local link "eighth.md"`,
      `${cachePathLabel}:15: broken local link "ninth.md"`,
      `${cachePathLabel}:15: broken local link "tenth.md"`,
      `${cachePathLabel}:16: broken local link "eleventh.md"`,
    ];
    assert.deepEqual(
      await validateMarkdownLinks(cacheFixturePath),
      visibleLinkDiagnostics,
    );
    assert.deepEqual(
      await validateMarkdownLinks(
        cacheFixturePath,
        new Set(
          ['inline.md', 'second-comment.md', 'second.md'].map((name) =>
            path.join(cacheFixtureRoot, name),
          ),
        ),
      ),
      [visibleLinkDiagnostics[1]],
    );

    await writeFile(
      path.join(cacheFixtureRoot, 'guide (v2).md'),
      '<a id="release(v2)"></a>\n',
    );
    await writeFile(
      cacheFixturePath,
      [
        '# Fixture',
        String.raw`[Guide](guide%20\(v2\).md#release\(v2\) "Release notes")`,
        '[Guide, URL encoded](guide%20%28v2%29.md#release%28v2%29)',
        String.raw`[Missing](missing\(v2\).md) [Next](next.md)`,
      ].join('\n'),
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:4: broken local link ${JSON.stringify(String.raw`missing\(v2\).md`)}`,
      `${cachePathLabel}:4: broken local link "next.md"`,
    ]);

    await writeFile(
      path.join(cacheFixtureRoot, 'guide(v2(draft)).md'),
      '<a id="release(v2)"></a>\n',
    );
    await writeFile(
      cacheFixturePath,
      [
        '# Fixture',
        '[Nested](guide(v2(draft)).md#release(v2) "Release notes")',
        String.raw`[Mixed](guide(v2\(draft\)).md#release\(v2\))`,
        '[Angled](<guide (v2).md#release(v2)> "Release notes")',
        '[Missing](missing(v2(draft)).md) [Next](next.md)',
        '[Missing](<missing (v2.md>) [Next](second.md)',
        '[Wrong anchor](<guide (v2).md#unavailable(v2)>)',
        '[Unclosed](missing(v2.md) [Next](third.md)',
        '[Invalid angle](<missing (v2).md) [Next](fourth.md)',
        '[Split angle](<missing\n(v2).md>) [Next](fifth.md)',
        '[Bare space](missing (v2).md) [Next](sixth.md)',
        '[Invalid title](missing(v2).md "unclosed) [Next](seventh.md)',
      ].join('\n'),
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:5: broken local link "missing(v2(draft)).md"`,
      `${cachePathLabel}:5: broken local link "next.md"`,
      `${cachePathLabel}:6: broken local link "missing (v2.md"`,
      `${cachePathLabel}:6: broken local link "second.md"`,
      `${cachePathLabel}:7: broken local anchor "guide (v2).md#unavailable(v2)" (missing #unavailable(v2))`,
      `${cachePathLabel}:8: broken local link "third.md"`,
      `${cachePathLabel}:9: broken local link "fourth.md"`,
      `${cachePathLabel}:11: broken local link "fifth.md"`,
      `${cachePathLabel}:12: broken local link "sixth.md"`,
      `${cachePathLabel}:13: broken local link "seventh.md"`,
    ]);

    await writeFile(
      cacheFixturePath,
      [
        '# Fixture',
        "[Valid](<guide (v2).md#release(v2)> 'Release notes')",
        String.raw`[Missing](missing.md 'It\'s a title') [Next](next.md)`,
        String.raw`[Missing](<missing (v2).md> (Release \(draft\)))`,
        String.raw`[Missing](double.md "An \"example\"")`,
        "[Invalid](unclosed.md 'An unclosed title) [Next](visible.md)",
        '[Invalid](unclosed.md (An unclosed title) [Next](after.md)',
        "[Missing](multiline.md 'A",
        "title')",
        "[Invalid](blank-line.md 'A",
        '',
        "title') [Next](last.md)",
      ].join('\n'),
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:3: broken local link "missing.md"`,
      `${cachePathLabel}:3: broken local link "next.md"`,
      `${cachePathLabel}:4: broken local link "missing (v2).md"`,
      `${cachePathLabel}:5: broken local link "double.md"`,
      `${cachePathLabel}:6: broken local link "visible.md"`,
      `${cachePathLabel}:7: broken local link "after.md"`,
      `${cachePathLabel}:8: broken local link "multiline.md"`,
      `${cachePathLabel}:12: broken local link "last.md"`,
    ]);

    const markdownWithLeadingWhitespace = [
      "[Valid](  <guide (v2).md#release(v2)> 'Release notes')",
      '[Missing]( space.md) [Missing](\ttab.md "Title")',
      '[Missing](\n  <missing draft.md>) [Missing](next.md)',
      '[Invalid](\n \nblank-line.md) [Missing](after.md)',
      '[Empty]( ) [Empty]( <>)',
    ].join('\n');
    const renderedLinks = Array.from(
      renderMarkdown(markdownWithLeadingWhitespace).matchAll(/href="([^"]*)"/g),
      ([, href]) => href,
    );
    assert.deepEqual(renderedLinks, [
      'guide%20(v2).md#release(v2)',
      'space.md',
      'tab.md',
      'missing%20draft.md',
      'next.md',
      'after.md',
      '',
      '',
    ]);
    await writeFile(cacheFixturePath, markdownWithLeadingWhitespace);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:2: broken local link "space.md"`,
      `${cachePathLabel}:2: broken local link "tab.md"`,
      `${cachePathLabel}:3: broken local link "missing draft.md"`,
      `${cachePathLabel}:4: broken local link "next.md"`,
      `${cachePathLabel}:7: broken local link "after.md"`,
    ]);

    await writeFile(path.join(cacheFixtureRoot, 'a&b.md'), '# Present\n');
    await writeFile(path.join(cacheFixtureRoot, 'a&amp;b.md'), '# Present\n');
    const markdownWithEmptyLabelsAndEntities = [
      '# Present',
      '[](a&amp;b.md&#35;present) [Named](&num;present)',
      String.raw`[Escaped](a\&amp;b.md) [Decoded once](a&amp;amp;b.md)`,
      '[External](https&colon;//example.org)',
      '[](a&#x26;b.md&num;absent) [Missing](<other&#32;draft.md>)',
      '[](missing.md) ![](ignored-image.md) `[](ignored-code.md)`',
      '[]() [Empty]( <>)',
    ].join('\n');
    assert.deepEqual(
      Array.from(
        renderMarkdown(markdownWithEmptyLabelsAndEntities).matchAll(
          /href="([^"]*)"/g,
        ),
        ([, href]) => href,
      ),
      [
        'a&#x26;b.md#present',
        '#present',
        'a&#x26;b.md',
        'a&#x26;amp;b.md',
        'https://example.org',
        'a&#x26;b.md#absent',
        'other draft.md',
        'missing.md',
        '',
        '',
      ],
    );
    await writeFile(cacheFixturePath, markdownWithEmptyLabelsAndEntities);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:5: broken local anchor "a&#x26;b.md&num;absent" (missing #absent; nearest anchor: #present)`,
      `${cachePathLabel}:5: broken local link "other&#32;draft.md"`,
      `${cachePathLabel}:6: broken local link "missing.md"`,
    ]);

    await writeFile(path.join(cacheFixtureRoot, 'guide?.md'), '# Release\n');
    const markdownWithQueries = [
      '# Contents',
      '[Encoded filename](guide%3F.md?mode=print#release)',
      '[Same document](?mode=print#contents)',
      '[Query only](?mode=%ZZ)',
      '[Entity delimiter](guide%3F.md&quest;mode=%ZZ#release)',
      '[Question in fragment](guide%3F.md?mode=print#release?draft)',
      '[Missing anchor](?mode=print#absent)',
      '[Missing file](missing.md?mode=print#release)',
      '[Invalid path](bad%ZZ.md?mode=print)',
      '[Invalid fragment](guide%3F.md?mode=print#bad%ZZ)',
    ].join('\n');
    await writeFile(cacheFixturePath, markdownWithQueries);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:6: broken local anchor "guide%3F.md?mode=print#release?draft" (missing #release?draft; nearest anchor: #release)`,
      `${cachePathLabel}:7: broken local anchor "?mode=print#absent" (missing #absent)`,
      `${cachePathLabel}:8: broken local link "missing.md?mode=print#release"`,
      `${cachePathLabel}:9: malformed percent-encoding in local path "bad%ZZ.md?mode=print" (path "bad%ZZ.md")`,
      `${cachePathLabel}:10: malformed percent-encoding in local anchor "guide%3F.md?mode=print#bad%ZZ" (fragment #bad%ZZ)`,
    ]);

    await mkdir(path.join(cacheFixtureRoot, 'notes'));
    await mkdir(path.join(cacheFixtureRoot, 'bundle.md'));
    const markdownWithDirectoriesAndWebUrls = [
      '[Root file](/README.md?view=1#development)',
      '[Root missing](/missing-root-file.md?view=1)',
      '[CDN](//cdn.example.org/guide.md?view=1#guide)',
      '[Encoded CDN](&#47;&#47;cdn.example.org/guide.md)',
      '[Directory](./notes/?view=1#guide)',
      '[Dotted directory](./bundle.md/?view=1#guide)',
      '[Missing directory](./missing/?view=1#guide)',
      '[File with trailing slash](guide%3F.md/?view=1#release)',
    ].join('\n');
    const renderedDirectoryLinks = renderMarkdown(
      markdownWithDirectoriesAndWebUrls,
    );
    assert.match(
      renderedDirectoryLinks,
      /href="\/README\.md\?view=1#development">/,
    );
    assert.match(
      renderedDirectoryLinks,
      /href="\/\/cdn\.example\.org\/guide\.md\?view=1#guide" [^>]*target="_blank"/,
    );
    assert.match(
      renderedDirectoryLinks,
      /href="\.\/bundle\.md\/\?view=1#guide">/,
    );
    await writeFile(cacheFixturePath, markdownWithDirectoriesAndWebUrls);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:2: broken local link "/missing-root-file.md?view=1"`,
      `${cachePathLabel}:7: broken local link "./missing/?view=1#guide"`,
      `${cachePathLabel}:8: broken local link "guide%3F.md/?view=1#release"`,
    ]);

    const markdownWithReferenceLinks = [
      '# Reference examples',
      '',
      '[Full][SHARED LABEL] and [Short] and [Collapsed][].',
      '[Another use][shared label] and [Outside].',
      '![Image][picture] and `[Code][sample]` and [Undefined].',
      '<!-- [Comment][comment] -->',
      '',
      '> [Nested][nested]',
      '',
      '[shared label]:',
      '  <guide%3F.md?mode=print#release> "A title"',
      '[shared label]: duplicate-missing.md',
      '[Short]: guide%3F.md#absent',
      '[Collapsed]: <lost file.md>',
      '[Outside]: //example.org/guide',
      '[picture]: missing-image.png',
      '[sample]: missing-code.md',
      '[comment]: missing-comment.md',
      '[nested]: guide%3F.md&#35;release',
      '[unused]: unused-missing.md',
      '',
      '```md',
      '[Ignored]: missing-example.md',
      '[Ignored]',
      '```',
    ].join('\n');
    assert.deepEqual(
      Array.from(
        renderMarkdown(markdownWithReferenceLinks).matchAll(/href="([^"]*)"/g),
        (match) => match[1],
      ),
      [
        'guide%3F.md?mode=print#release',
        'guide%3F.md#absent',
        'lost%20file.md',
        'guide%3F.md?mode=print#release',
        '//example.org/guide',
        'guide%3F.md#release',
      ],
    );
    await writeFile(
      cacheFixturePath,
      `---\ntitle: References\n---\n${markdownWithReferenceLinks}`.replaceAll(
        '\n',
        '\r\n',
      ),
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:16: broken local anchor "guide%3F.md#absent" (missing #absent)`,
      `${cachePathLabel}:17: broken local link "lost file.md"`,
    ]);

    const markdownWithTableReferences = [
      '| Link | Preview |',
      '| --- | --- |',
      '| [Download][shared] | ![Preview][shared] |',
      '| [shared][] | ![Unused image][image-only] |',
      '| [Split][ | label] |',
      '',
      '[shared]: missing-download.png',
      '[image-only]: missing-image.png',
      '[| label]: missing-cross-cell.md',
    ].join('\n');
    const renderedTable = renderMarkdown(markdownWithTableReferences);
    assert.deepEqual(
      Array.from(
        renderedTable.matchAll(/href="([^"]*)"/g),
        (match) => match[1],
      ),
      ['missing-download.png', 'missing-download.png'],
    );
    assert.deepEqual(
      Array.from(renderedTable.matchAll(/src="([^"]*)"/g), (match) => match[1]),
      ['missing-download.png', 'missing-image.png'],
    );
    await writeFile(cacheFixturePath, markdownWithTableReferences);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:7: broken local link "missing-download.png"`,
    ]);

    const markdownWithEscapedTableLabels = [
      String.raw`> | [Header][topic\|guide] | Preview |`,
      '> | --- | --- |',
      String.raw`> | [topic\|guide][] | ![Image][topic\|image] | [Overflow][hidden] |`,
      '> | [topic\\|guide] | `[Code][topic\\|code]` |',
      '',
      String.raw`[Outside][topic\|guide]`,
      '',
      '[topic|guide]: missing-table-guide.md',
      String.raw`[topic\|guide]: missing-outside-guide.md`,
      '[topic|image]: missing-image.png',
      '[topic|code]: missing-code.md',
      '[hidden]: missing-overflow.md',
    ].join('\n');
    assert.deepEqual(
      Array.from(
        renderMarkdown(markdownWithEscapedTableLabels).matchAll(
          /href="([^"]*)"/g,
        ),
        (match) => match[1],
      ),
      [
        'missing-table-guide.md',
        'missing-table-guide.md',
        'missing-table-guide.md',
        'missing-outside-guide.md',
      ],
    );
    await writeFile(cacheFixturePath, markdownWithEscapedTableLabels);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:8: broken local link "missing-table-guide.md"`,
      `${cachePathLabel}:9: broken local link "missing-outside-guide.md"`,
    ]);

    const markdownWithInlineTableLinks = [
      '| [Header](missing-header.md) | Second |',
      '| --- | --- |',
      '| [Cross | cell](missing-cross-label.md) |',
      '| [Cross destination](bad|path.md) |',
      '| [Body](missing-body.md) | [Other](missing-other.md) | [Overflow](missing-overflow.md) |',
      '| [Pipe\\|label](missing\\|pipe.md) | `[Code](missing-code.md)` |',
      '| [Cross-row',
      'cell](missing-cross-row.md) |',
      '',
      '[Outside](missing-outside.md)',
    ].join('\n');
    assert.deepEqual(
      Array.from(
        renderMarkdown(markdownWithInlineTableLinks).matchAll(
          /href="([^"]*)"/g,
        ),
        (match) => match[1],
      ),
      [
        'missing-header.md',
        'missing-body.md',
        'missing-other.md',
        'missing%7Cpipe.md',
        'missing-outside.md',
      ],
    );
    await writeFile(
      cacheFixturePath,
      `---\ntitle: Table links\n---\n${markdownWithInlineTableLinks}`.replaceAll(
        '\n',
        '\r\n',
      ),
    );
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:4: broken local link "missing-header.md"`,
      `${cachePathLabel}:8: broken local link "missing-body.md"`,
      `${cachePathLabel}:8: broken local link "missing-other.md"`,
      `${cachePathLabel}:9: broken local link ${JSON.stringify('missing\\|pipe.md')}`,
      `${cachePathLabel}:13: broken local link "missing-outside.md"`,
    ]);
    await writeFile(path.join(cacheFixtureRoot, 'missing|pipe.md'), '# Pipe\n');
    assert.equal((await validateMarkdownLinks(cacheFixturePath)).length, 4);

    const markdownWithSingleColumn = [
      '[Header](missing-single-header.md)',
      ':---:',
      '[Broken',
      'label](missing-split-row.md)',
    ].join('\n');
    assert.deepEqual(
      Array.from(
        renderMarkdown(markdownWithSingleColumn).matchAll(/href="([^"]*)"/g),
        (match) => match[1],
      ),
      ['missing-single-header.md'],
    );
    await writeFile(cacheFixturePath, markdownWithSingleColumn);
    assert.deepEqual(await validateMarkdownLinks(cacheFixturePath), [
      `${cachePathLabel}:1: broken local link "missing-single-header.md"`,
    ]);
  } finally {
    await rm(cacheFixtureRoot, { recursive: true, force: true });
  }

  assert.deepEqual(
    getExplicitHtmlAnchorDefinitions(
      '<hr id="void-anchor">\n<a name=self-closing-anchor />\n<input id="encoded&amp;anchor" />',
    ).map(({ anchor, attributeName, lineNumber }) => ({
      anchor,
      attributeName,
      lineNumber,
    })),
    [
      { anchor: 'void-anchor', attributeName: 'id', lineNumber: 1 },
      {
        anchor: 'self-closing-anchor',
        attributeName: 'name',
        lineNumber: 2,
      },
      { anchor: 'encoded&anchor', attributeName: 'id', lineNumber: 3 },
    ],
  );

  assert.deepEqual(
    getExplicitHtmlAnchorDefinitions(
      '<div id="lf-anchor"></div>\n<section\r\n  id="crlf-anchor"\r\n></section>\r<a name=cr-anchor></a>',
      10,
    ).map(({ anchor, attributeName, lineNumber }) => ({
      anchor,
      attributeName,
      lineNumber,
    })),
    [
      { anchor: 'lf-anchor', attributeName: 'id', lineNumber: 10 },
      { anchor: 'crlf-anchor', attributeName: 'id', lineNumber: 12 },
      { anchor: 'cr-anchor', attributeName: 'name', lineNumber: 14 },
    ],
  );

  assert.deepEqual(
    getExplicitHtmlAnchorDefinitions(
      [
        '`<span id="inline-code"></span>`',
        '<!--',
        '<div id="commented-anchor"></div>',
        '-->',
        '```html',
        '<div id="fenced-anchor"></div>',
        '```',
        '<section',
        '  class="checkpoint"',
        '  id="real-multiline-anchor"',
        '></section>',
        '<a name=real-legacy-anchor></a>',
      ].join('\n'),
      20,
    ).map(({ anchor, attributeName, lineNumber }) => ({
      anchor,
      attributeName,
      lineNumber,
    })),
    [
      {
        anchor: 'real-multiline-anchor',
        attributeName: 'id',
        lineNumber: 29,
      },
      {
        anchor: 'real-legacy-anchor',
        attributeName: 'name',
        lineNumber: 31,
      },
    ],
  );

  assert.deepEqual(
    getExplicitHtmlAnchorDefinitions(
      [
        '<div id="malformed&bogus;anchor"></div>',
        '<div id="ambiguous&amp=anchor"></div>',
        '<div id="semicolonless&copy!anchor"></div>',
      ].join('\n'),
    ).map(({ anchor }) => anchor),
    ['malformed&bogus;anchor', 'ambiguous&amp=anchor', 'semicolonless©!anchor'],
  );

  assert.deepEqual(
    getNearestAnchorSuggestions(
      'guidee',
      new Set(['guide', 'guides', 'guide-2', 'guide-20', 'guide-1']),
    ),
    ['guide', 'guide-1', 'guide-2', 'guide-20', 'guides'],
  );

  await runCase('valid-minimal', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<hr id="void&amp;anchor">\n<a name=self-closing&amp;anchor />\n\nSee [the void anchor](#void%26anchor) and [the self-closing anchor](#self-closing%26anchor).\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div id="malformed&bogus;anchor"></div>\n<div id="ambiguous&amp=anchor"></div>\n<div id="ambiguous&=anchor"></div>\n<div id="semicolonless&copy!anchor"></div>\n\nSee [the malformed entity anchor](#malformed%26bogus%3Banchor), [the ambiguous entity anchor](#ambiguous%26amp%3Danchor), [the literal ampersand anchor](#ambiguous%26%3Danchor), and [the semicolon-less entity anchor](#semicolonless%C2%A9!anchor).\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:19: duplicate explicit HTML anchor "entity&duplicate" \(first defined on line 17\)/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div id="entity&amp;duplicate" />\n\n<span id="entity&#38;duplicate"></span>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:19: duplicate explicit HTML anchor "duplicate-guide" \(first defined on line 17\)[\s\S]*README\.md:13: duplicate explicit HTML anchor "duplicate-readme" \(first defined on line 11\)/,
    mutate: async (fixtureRoot) => {
      const duplicateAnchors = [
        [
          'skills/test-skill/references/integration-notes.md',
          '\n<div id="duplicate-guide"></div>\n\n<span id="duplicate-guide"></span>\n',
        ],
        [
          'README.md',
          '\n<div id = "duplicate-readme"></div>\n\n<section id="duplicate-readme"></section>\n',
        ],
      ];

      for (const [relativePath, duplicateMarkup] of duplicateAnchors) {
        const markdownPath = path.join(fixtureRoot, relativePath);
        const markdownRaw = await readFile(markdownPath, 'utf8');
        await writeFile(markdownPath, `${markdownRaw}${duplicateMarkup}`);
      }
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div\n  class="checkpoint"\n  id =\n    "multiline-checkpoint"\n></div>\n\nSee [the multiline anchor](#multiline-checkpoint).\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<a title="1 > 0" id="quoted-angle-id" name=unquoted-legacy></a>\n\nSee [the id anchor](#quoted-angle-id) and [the legacy anchor](#unquoted-legacy).\n\n<a id="mixed-id" name="mixed-name"></a>\n\nSee [the mixed id](#mixed-id) and [the mixed name](#mixed-name).\n\n<a name=></a>\n<a name=\`malformed></a>\n<a name='unterminated></a>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:17: duplicate explicit HTML anchor "same-anchor" \(first defined on line 17\)/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<a title='next > previous' id="same-anchor" name=same-anchor></a>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:22: duplicate explicit HTML anchor "multiline-duplicate" \(first defined on line 18\)[\s\S]*skills\/test-skill\/references\/integration-notes\.md:25: generated heading anchor "multiline-duplicate" collides with explicit HTML anchor defined on line 18/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div\n  id="multiline-duplicate"\n></div>\n\n<span\n  id = 'multiline-duplicate'\n></span>\n\n## Multiline duplicate\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<a\n  class="checkpoint"\n  name = "legacy-checkpoint"\n></a>\n\nSee [the legacy anchor](#legacy-checkpoint).\n\n<div name="not-an-anchor"></div>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:19: duplicate explicit HTML anchor "legacy-duplicate" \(first defined on line 17\)[\s\S]*skills\/test-skill\/references\/integration-notes\.md:21: empty or whitespace-only explicit HTML anchor name[\s\S]*skills\/test-skill\/references\/integration-notes\.md:25: generated heading anchor "legacy-heading" collides with explicit HTML anchor defined on line 23/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<a name="legacy-duplicate"></a>\n\n<a name='legacy-duplicate'></a>\n\n<a name="  "></a>\n\n<a name="legacy-heading"></a>\n\n## Legacy heading\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:21: generated heading anchor "guide-1" collides with explicit HTML anchor defined on line 17[\s\S]*skills\/test-skill\/references\/integration-notes\.md:27: explicit HTML anchor "guide-after-1" collides with generated heading anchor defined on line 25/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<a name="guide-1"></a>\n\n## Guide\n\n## Guide\n\n## Guide after\n\n## Guide after\n\n<div id="guide-after-1"></div>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div\n  class="unfinished"\n\nAdjacent prose mentions id="not-an-anchor" and later uses > punctuation.\n\n## Still a heading\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:17: empty or whitespace-only explicit HTML anchor id[\s\S]*skills\/test-skill\/references\/integration-notes\.md:19: empty or whitespace-only explicit HTML anchor id/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div id=""></div>\n\n<span id='   '></span>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:17: explicit HTML anchor "integration-notes" collides with generated heading anchor defined on line 7[\s\S]*skills\/test-skill\/references\/integration-notes\.md:21: generated heading anchor "manual-section" collides with explicit HTML anchor defined on line 19/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div id="integration-notes"></div>\n\n<span id="manual-section"></span>\n\n## Manual section\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\nSetext Guide\n============\n\nSee [the first heading](#setext-guide).\n\nSetext Guide\n------------\n\nSee [the repeated heading](#setext-guide-1).\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:19: generated heading anchor "setext-before" collides with explicit HTML anchor defined on line 17[\s\S]*skills\/test-skill\/references\/integration-notes\.md:25: explicit HTML anchor "setext-after" collides with generated heading anchor defined on line 22/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\n<div id="setext-before"></div>\n\nSetext Before\n-------------\n\nSetext After\n============\n\n<span id="setext-after"></span>\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:19: duplicate explicit HTML anchor "duplicate-guide" \(first defined on line 17\)/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      const withDuplicates = `${notesRaw}\n<div id="duplicate-guide"></div>\n\n<span id="duplicate-guide"></span>\n`;
      await writeFile(notesPath, withDuplicates.replace(/\r?\n/g, '\r\n'));
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/references\/integration-notes\.md:19: duplicate explicit HTML anchor "mixed-newline-guide" \(first defined on line 17\)/,
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'references',
        'integration-notes.md',
      );
      const notesRaw = await readFile(notesPath, 'utf8');
      await writeFile(
        notesPath,
        `${notesRaw}\r<div id="mixed-newline-guide"></div>\r\n\r<span id="mixed-newline-guide"></span>\n`,
      );
    },
  });

  await runCase('valid-minimal', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const readmePath = path.join(fixtureRoot, 'README.md');
      const readmeRaw = await readFile(readmePath, 'utf8');
      await writeFile(
        readmePath,
        `${readmeRaw}\n<div data-id="not-an-anchor"></div>\n<div data-id="not-an-anchor"></div>\n<div title='prose id="not-an-anchor"'></div>\n<div title='more prose id="not-an-anchor"'></div>\n\n\`<span id="not-an-anchor"></span>\`\n\`<span id="not-an-anchor"></span>\`\n\n<!-- <div id="not-an-anchor"></div>\n<div\n  id="not-an-anchor"\n></div> -->\n\n\`\`\`html\n<div id="not-an-anchor"></div>\n<div\n  id="not-an-anchor"\n></div>\n\`\`\`\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const crlfPaths = [
        'README.md',
        'docs/guide.md',
        'skills/test-skill/SKILL.md',
        'skills/test-skill/references/integration-notes.md',
      ];

      for (const relativePath of crlfPaths) {
        const markdownPath = path.join(fixtureRoot, relativePath);
        const markdownRaw = await readFile(markdownPath, 'utf8');
        await writeFile(markdownPath, markdownRaw.replace(/\r?\n/g, '\r\n'));
      }
    },
  });

  await runCase('frontmatter-line-numbers', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:10: broken local anchor "references\/integration-notes\.md#guide-misspelled"[\s\S]*skills\/test-skill\/SKILL\.md:12: broken local anchor "references\/integration-notes\.md#second-missing-guide"[\s\S]*README\.md:12: broken local anchor "skills\/shared\/references\/overview\.md#missing-shared-anchor"/,
  });

  await runCase('frontmatter-line-numbers', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:10: broken local anchor "references\/integration-notes\.md#guide-misspelled"[\s\S]*skills\/test-skill\/SKILL\.md:12: broken local anchor "references\/integration-notes\.md#second-missing-guide"[\s\S]*README\.md:12: broken local anchor "skills\/shared\/references\/overview\.md#missing-shared-anchor"/,
    mutate: async (fixtureRoot) => {
      const crlfPaths = [
        'README.md',
        'skills/test-skill/SKILL.md',
        'skills/test-skill/references/integration-notes.md',
      ];

      for (const relativePath of crlfPaths) {
        const markdownPath = path.join(fixtureRoot, relativePath);
        const markdownRaw = await readFile(markdownPath, 'utf8');
        await writeFile(markdownPath, markdownRaw.replace(/\r?\n/g, '\r\n'));
      }
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:10: malformed percent-encoding in local anchor "references\/integration-notes\.md#%ZZ-invalid" \(fragment #%ZZ-invalid\)[\s\S]*skills\/test-skill\/SKILL\.md:11: broken local anchor "references\/integration-notes\.md#missing-after-malformed"/,
    mutate: async (fixtureRoot) => {
      const skillPath = path.join(
        fixtureRoot,
        'skills',
        'test-skill',
        'SKILL.md',
      );
      const skillRaw = await readFile(skillPath, 'utf8');
      await writeFile(
        skillPath,
        `${skillRaw}\nBroken [encoded anchor](references/integration-notes.md#%ZZ-invalid).\nBroken [following anchor](references/integration-notes.md#missing-after-malformed).\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
    mutate: async (fixtureRoot) => {
      const unicodeGuidePath = path.join(
        fixtureRoot,
        'docs',
        'Руководство 東京.md',
      );
      await writeFile(unicodeGuidePath, '# Секция 東京\n');

      const readmePath = path.join(fixtureRoot, 'README.md');
      const readmeRaw = await readFile(readmePath, 'utf8');
      await writeFile(
        readmePath,
        `${readmeRaw}\nSee the [mixed encoded Unicode guide](docs/%D0%A0%D1%83%D0%BA%D0%BE%D0%B2%D0%BE%D0%B4%D1%81%D1%82%D0%B2%D0%BE%20東京.md#%D1%81%D0%B5%D0%BA%D1%86%D0%B8%D1%8F-%E6%9D%B1%E4%BA%AC).\n`,
      );
    },
  });

  await runCase('valid-frontmatter', {
    expectSuccess: false,
    expectedText:
      /README\.md:11: malformed percent-encoding in local path "docs\/%ZZ-guide\.md" \(path "docs\/%ZZ-guide\.md"\)/,
    mutate: async (fixtureRoot) => {
      const readmePath = path.join(fixtureRoot, 'README.md');
      const readmeRaw = await readFile(readmePath, 'utf8');
      await writeFile(
        readmePath,
        `${readmeRaw}\nSee the [malformed encoded path](docs/%ZZ-guide.md).\n`,
      );
    },
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'skills/test-skill/SKILL.md,README.md'],
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'skills/test-skill'],
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'skills/test-skill/references'],
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'README.md'],
    expectSuccess: true,
    expectedText:
      /No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'docs'],
    expectSuccess: true,
    expectedText:
      /No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'skills/shared/references'],
    expectSuccess: true,
    expectedText:
      /No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'docs,notes/todo.txt,missing.txt'],
    expectSuccess: true,
    expectedText:
      /Additional --paths selection details: ignored existing non-markdown path\(s\): notes\/todo\.txt; unmatched path\(s\): missing\.txt\.[\s\S]*No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'notes/todo.txt'],
    expectSuccess: true,
    expectedText:
      /No skill folders or repository markdown docs matched the selected --paths input; nothing to validate \(ignored existing non-markdown path\(s\): notes\/todo\.txt\.\)/,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'notes/extra.md'],
    expectSuccess: true,
    expectedText:
      /No skill folders or repository markdown docs matched the selected --paths input; nothing to validate \(ignored existing markdown path\(s\) outside tracked docs: notes\/extra\.md\.\)/,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'missing.txt'],
    expectSuccess: true,
    expectedText:
      /No skill folders or repository markdown docs matched the selected --paths input; nothing to validate \(unmatched path\(s\): missing\.txt\.\)/,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'notes/extra.md,missing.txt'],
    expectSuccess: true,
    expectedText:
      /No skill folders or repository markdown docs matched the selected --paths input; nothing to validate \(ignored existing markdown path\(s\) outside tracked docs: notes\/extra\.md; unmatched path\(s\): missing\.txt\.\)/,
  });

  await runCase('valid-minimal', {
    args: ['--paths', 'README.md,notes/todo.txt'],
    expectSuccess: true,
    expectedText:
      /Additional --paths selection details: ignored existing non-markdown path\(s\): notes\/todo\.txt\.[\s\S]*No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runCase('valid-minimal', {
    args: [
      '--paths',
      'missing-1.md,missing-2.md,missing-3.md,missing-4.md,missing-5.md,missing-6.md,missing-7.md',
    ],
    expectSuccess: true,
    expectedText:
      /No skill folders or repository markdown docs matched the selected --paths input; nothing to validate \(unmatched path\(s\): missing-1\.md, missing-2\.md, missing-3\.md, missing-4\.md, missing-5\.md, \.\.\. \(\+2 more\)\.\)/,
  });

  await runCase('valid-minimal', {
    args: [
      '--paths',
      'notes/todo.txt,notes/another.txt,notes/third.txt,notes/fourth.txt,notes/fifth.txt,notes/sixth.txt',
    ],
    expectSuccess: true,
    expectedText:
      /No skill folders or repository markdown docs matched the selected --paths input; nothing to validate \(ignored existing non-markdown path\(s\): notes\/another\.txt, notes\/fifth\.txt, notes\/fourth\.txt, notes\/sixth\.txt, notes\/third\.txt, \.\.\. \(\+1 more\)\.\)/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--changed'],
    mutate: async (fixtureRoot) => {
      await writeFile(
        path.join(fixtureRoot, 'notes', 'todo.txt'),
        'updated outside tracked docs\n',
      );
    },
    expectedText:
      /No changed skill folders or tracked repository markdown docs detected; nothing to validate\./,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--staged'],
    mutate: async (fixtureRoot) => {
      const notesPath = path.join(fixtureRoot, 'notes', 'todo.txt');
      const current = await readFile(notesPath, 'utf8');
      await writeFile(notesPath, `${current}staged update\n`);
      await execFile('git', ['add', 'notes/todo.txt'], { cwd: fixtureRoot });
    },
    expectedText:
      /No changed skill folders or tracked repository markdown docs detected; nothing to validate\./,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--changed'],
    mutate: async (fixtureRoot) => {
      await writeFile(
        path.join(fixtureRoot, 'docs', 'руководство.md'),
        '# Руководство\n',
      );
    },
    expectedText:
      /No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--staged'],
    mutate: async (fixtureRoot) => {
      const relativePath = 'docs/руководство.md';
      await writeFile(path.join(fixtureRoot, relativePath), '# Руководство\n');
      await execFile('git', ['add', relativePath], { cwd: fixtureRoot });
    },
    expectedText:
      /No changed skill folders detected; validating changed repository markdown links only\.[\s\S]*Validated 0 skill example contract\(s\) and changed repository markdown links\./,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--base', 'HEAD^1'],
    mutate: async (fixtureRoot) => {
      const relativePath = 'docs/руководство -> новое.md';
      await writeFile(
        path.join(fixtureRoot, relativePath),
        '# Руководство\n\n[Missing](missing.md)\n',
      );
      await execFile('git', ['add', relativePath], { cwd: fixtureRoot });
      await execFile('git', ['commit', '-m', 'Change docs'], {
        cwd: fixtureRoot,
      });
      const { stdout } = await execFile('git', ['status', '--porcelain'], {
        cwd: fixtureRoot,
      });
      assert.equal(stdout, '');
    },
    expectSuccess: false,
    expectedText:
      /docs\/руководство -> новое\.md:3: broken local link "missing\.md"/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--changed'],
    mutate: async (fixtureRoot) => {
      await execFile('git', ['mv', 'docs/guide.md', 'docs/гид -> новый.md'], {
        cwd: fixtureRoot,
      });
    },
    expectSuccess: false,
    expectedText:
      /skills\/shared\/references\/overview\.md:3: broken local link "\.\.\/\.\.\/\.\.\/docs\/guide\.md#fixture-guide"/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--staged'],
    mutate: async (fixtureRoot) => {
      const readme = path.join(fixtureRoot, 'README.md');
      await writeFile(readme, '# Fixture\n\n[Asset](notes/todo.txt)\n');
      await execFile('git', ['commit', '-am', 'Link the asset'], {
        cwd: fixtureRoot,
      });
      await execFile('git', ['rm', 'notes/todo.txt'], { cwd: fixtureRoot });
    },
    expectSuccess: false,
    expectedText: /^README\.md:3: broken local link "notes\/todo\.txt"\n?$/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--staged'],
    mutate: async (fixtureRoot) => {
      await writeFile(
        path.join(fixtureRoot, 'README.md'),
        '# Fixture\n\n```markdown\n[Asset example](notes/todo.txt)\n```\n',
      );
      await execFile('git', ['commit', '-am', 'Show an example link'], {
        cwd: fixtureRoot,
      });
      await execFile('git', ['rm', 'notes/todo.txt'], { cwd: fixtureRoot });
    },
    expectedText:
      /No changed skill folders or tracked repository markdown docs detected/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--base', 'HEAD^1'],
    mutate: async (fixtureRoot) => {
      await writeFile(
        path.join(fixtureRoot, 'README.md'),
        [
          '# Fixture',
          '',
          '| Download | Preview |',
          '| --- | --- |',
          String.raw`| [Asset][asset\|download] | ![Preview][asset\|download] | [Overflow][unused] |`,
          String.raw`| [asset\|download][] and [asset\|download] | |`,
          '| [Direct](notes/todo.txt?view=2) | | [Hidden](notes/todo.txt) |',
          '',
          '[asset|download]: notes/todo.txt?view=1',
          '[unused]: notes/todo.txt',
        ].join('\n'),
      );
      await execFile('git', ['commit', '-am', 'Link the asset by reference'], {
        cwd: fixtureRoot,
      });
      await execFile('git', ['mv', 'notes/todo.txt', 'notes/renamed.txt'], {
        cwd: fixtureRoot,
      });
      await execFile('git', ['commit', '-m', 'Rename linked asset'], {
        cwd: fixtureRoot,
      });
    },
    expectSuccess: false,
    expectedText:
      /^README\.md:7: broken local link "notes\/todo\.txt\?view=2"\nREADME\.md:9: broken local link "notes\/todo\.txt\?view=1"\n?$/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--base', 'HEAD^1'],
    mutate: async (fixtureRoot) => {
      const asset = 'notes/archive/old/asset.txt';
      await mkdir(path.join(fixtureRoot, path.dirname(asset)), {
        recursive: true,
      });
      await writeFile(path.join(fixtureRoot, asset), 'An archived asset\n');
      await writeFile(
        path.join(fixtureRoot, 'README.md'),
        [
          '# Fixture',
          '[Archive](notes/archive/?view=1#summary)',
          '[Nested directory](/notes/archive/old/)',
          '[Remaining directory](notes/)',
          '[Unrelated pre-existing broken link](unrelated/)',
        ].join('\n'),
      );
      await execFile('git', ['add', 'README.md', asset], { cwd: fixtureRoot });
      await execFile('git', ['commit', '-m', 'Link archived directories'], {
        cwd: fixtureRoot,
      });
      await execFile('git', ['rm', asset], { cwd: fixtureRoot });
      await execFile('git', ['commit', '-m', 'Remove last archived asset'], {
        cwd: fixtureRoot,
      });
      const { stdout } = await execFile('git', ['status', '--porcelain'], {
        cwd: fixtureRoot,
      });
      assert.equal(stdout, '');
    },
    expectSuccess: false,
    expectedText:
      /^README\.md:2: broken local link "notes\/archive\/\?view=1#summary"\nREADME\.md:3: broken local link "\/notes\/archive\/old\/"\n?$/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--base', 'HEAD^1'],
    mutate: async (fixtureRoot) => {
      const oldAsset = 'notes/todo (draft).txt';
      await execFile('git', ['mv', 'notes/todo.txt', oldAsset], {
        cwd: fixtureRoot,
      });
      await writeFile(
        path.join(fixtureRoot, 'README.md'),
        [
          '# Fixture',
          '',
          String.raw`[Asset](notes/todo%20\(draft\).txt)`,
          '',
          '```markdown',
          "[Asset example](<notes/todo (draft).txt> 'Draft')",
          '```',
          '',
          "[Asset](<notes/todo (draft).txt> 'Draft')",
          '',
          '[Asset on a continuation line](',
          "  <notes/todo (draft).txt> 'Draft')",
          '[](<notes/todo&#32;(draft).txt>)',
          '[Asset with query](notes/todo%20(draft).txt?download=1)',
          '',
        ].join('\n'),
      );
      await execFile(
        'git',
        ['commit', '-am', 'Link the asset in prose and code'],
        {
          cwd: fixtureRoot,
        },
      );
      await execFile('git', ['mv', oldAsset, 'notes/todo-final.txt'], {
        cwd: fixtureRoot,
      });
      await execFile('git', ['commit', '-m', 'Move the linked asset'], {
        cwd: fixtureRoot,
      });
      const { stdout } = await execFile('git', ['status', '--porcelain'], {
        cwd: fixtureRoot,
      });
      assert.equal(stdout, '');
    },
    expectSuccess: false,
    expectedText:
      /^README\.md:3: broken local link "notes\/todo%20\\\\\(draft\\\\\)\.txt"\nREADME\.md:9: broken local link "notes\/todo \(draft\)\.txt"\nREADME\.md:11: broken local link "notes\/todo \(draft\)\.txt"\nREADME\.md:13: broken local link "notes\/todo&#32;\(draft\)\.txt"\nREADME\.md:14: broken local link "notes\/todo%20\(draft\)\.txt\?download=1"\n?$/,
  });

  await runGitCase({
    caseName: 'valid-minimal',
    args: ['--base', 'HEAD^1'],
    mutate: async (fixtureRoot) => {
      await writeFile(
        path.join(fixtureRoot, 'README.md'),
        '# Fixture\n\n[Unrelated](missing.md)\n',
      );
      await execFile('git', ['commit', '-am', 'Set up unrelated link'], {
        cwd: fixtureRoot,
      });
      await writeFile(
        path.join(fixtureRoot, 'skills/shared/references/overview.md'),
        '# Renamed Overview\n',
      );
      await execFile('git', ['commit', '-am', 'Rename shared anchor'], {
        cwd: fixtureRoot,
      });
    },
    expectSuccess: false,
    expectedText:
      /^skills\/test-skill\/references\/integration-notes\.md:3: broken local anchor "\.\.\/\.\.\/shared\/references\/overview\.md#shared-overview" \(missing #shared-overview[^\n]*\)\n?$/,
  });

  await runCase('invalid-markdown-syntax', {
    expectSuccess: true,
    expectedText:
      /Validated 1 skill example contract\(s\) and repository markdown links\./,
  });

  await runCase('malformed-frontmatter', {
    expectSuccess: false,
    expectedText: /README\.md: invalid YAML front matter/,
  });

  await runCase('malformed-agent-metadata', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/agents\/openai\.yaml:10:1: invalid YAML \(Flow sequence in block collection must be sufficiently indented and end with a \]/,
  });

  await runCase('invalid-icon-path', {
    expectSuccess: false,
    expectedText:
      /interface\.icon must point to \.svg, \.png, \.jpg, \.jpeg, \.webp/,
  });

  await runCase('broken-anchor', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:3: broken local anchor .*nearest anchor: #guide/,
  });

  await runCase('broken-anchor-many-suggestions', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:3: broken local anchor .*missing #guidee; nearest anchors: #guide, #guide-1, #guide-2, #guide-3, #guide-4, \.\.\. \(\+3 more\)/,
  });

  await runCase('broken-anchor-no-suggestion', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:3: broken local anchor "references\/integration-notes\.md#totally-missing-anchor" \(missing #totally-missing-anchor\)(?![\s\S]*nearest anchor)/,
  });

  await runCase('multiple-markdown-errors', {
    expectSuccess: false,
    expectedText:
      /README\.md:3: broken local anchor .*missing #missing-anchor[\s\S]*docs\/guide\.md:3: broken local link "\.\.\/missing\.md"/,
  });

  await runCase('truncated-markdown-errors', {
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:4: broken local anchor "references\/integration-notes\.md#missing-epsilon"[\s\S]*README\.md:3: broken local anchor "skills\/shared\/references\/overview\.md#missing-alpha"[\s\S]*README\.md:6: broken local link "missing-readme-doc-2\.md"[\s\S]*\.\.\. truncated 4 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 5 hidden source file\(s\)\): docs\/guide\.md \(\+4\)\./,
  });

  await runCase('truncated-markdown-errors', {
    args: ['--markdown-error-limit', '0'],
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:4: broken local anchor "references\/integration-notes\.md#missing-epsilon"[\s\S]*docs\/guide\.md:6: broken local link "\.\.\/missing-docs-2\.md"(?![\s\S]*truncated)/,
  });

  await runCase('truncated-markdown-errors', {
    args: ['--markdown-error-limit', '2'],
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:4: broken local anchor "references\/integration-notes\.md#missing-epsilon"[\s\S]*skills\/test-skill\/SKILL\.md:5: broken local anchor "references\/integration-notes\.md#missing-zeta"[\s\S]*\.\.\. truncated 10 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 5 hidden source file\(s\)\): skills\/test-skill\/SKILL\.md \(\+2\), README\.md \(\+4\), docs\/guide\.md \(\+4\)\./,
  });

  await runCase('truncated-markdown-errors', {
    args: [
      '--paths',
      'README.md,docs,skills/test-skill',
      '--markdown-error-limit',
      '3',
    ],
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:4: broken local anchor "references\/integration-notes\.md#missing-epsilon"[\s\S]*skills\/test-skill\/SKILL\.md:6: broken local link "\.\.\/\.\.\/missing-skill-doc-1\.md"[\s\S]*\.\.\. truncated 9 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 5 hidden source file\(s\)\): skills\/test-skill\/SKILL\.md \(\+1\), README\.md \(\+4\), docs\/guide\.md \(\+4\)\./,
  });

  await runCase('truncated-markdown-errors', {
    args: [
      '--paths',
      'README.md,docs,skills/test-skill',
      '--markdown-error-limit',
      '1',
      '--markdown-hidden-file-limit',
      '2',
    ],
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:4: broken local anchor "references\/integration-notes\.md#missing-epsilon"[\s\S]*\.\.\. truncated 11 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 2 hidden source file\(s\)\): skills\/test-skill\/SKILL\.md \(\+3\), README\.md \(\+4\), \.\.\. \(\+1 more file\(s\)\)\./,
  });

  await runCase('valid-minimal', {
    args: ['--markdown-error-limit', 'abc'],
    expectSuccess: false,
    expectedText: /--markdown-error-limit must be a non-negative integer/,
  });

  await runCase('valid-minimal', {
    env: {
      SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS: 'abc',
    },
    expectSuccess: false,
    expectedText:
      /SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS must be a non-negative integer/,
  });

  await runCase('truncated-markdown-errors', {
    env: {
      SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS: '3',
    },
    expectSuccess: false,
    expectedText:
      /skills\/test-skill\/SKILL\.md:4: broken local anchor "references\/integration-notes\.md#missing-epsilon"[\s\S]*skills\/test-skill\/SKILL\.md:6: broken local link "\.\.\/\.\.\/missing-skill-doc-1\.md"[\s\S]*\.\.\. truncated 9 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 5 hidden source file\(s\)\): skills\/test-skill\/SKILL\.md \(\+1\), README\.md \(\+4\), docs\/guide\.md \(\+4\)\./,
  });

  await runCase('truncated-markdown-many-files', {
    args: ['--markdown-error-limit', '1'],
    expectSuccess: false,
    expectedText:
      /README\.md:3: broken local link "missing-readme-doc\.md"[\s\S]*\.\.\. truncated 6 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 5 hidden source file\(s\)\): docs\/alpha\.md \(\+1\), docs\/bravo\.md \(\+1\), docs\/charlie\.md \(\+1\), docs\/delta\.md \(\+1\), docs\/echo\.md \(\+1\), \.\.\. \(\+1 more file\(s\)\)\./,
  });

  await runCase('truncated-markdown-many-files', {
    args: ['--markdown-error-limit', '1', '--markdown-hidden-file-limit', '2'],
    expectSuccess: false,
    expectedText:
      /README\.md:3: broken local link "missing-readme-doc\.md"[\s\S]*\.\.\. truncated 6 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing up to 2 hidden source file\(s\)\): docs\/alpha\.md \(\+1\), docs\/bravo\.md \(\+1\), \.\.\. \(\+4 more file\(s\)\)\./,
  });

  await runCase('truncated-markdown-many-files', {
    args: ['--markdown-error-limit', '1', '--markdown-hidden-file-limit', '0'],
    expectSuccess: false,
    expectedText:
      /README\.md:3: broken local link "missing-readme-doc\.md"[\s\S]*\.\.\. truncated 6 additional markdown validation error\(s\)\.[\s\S]*\.\.\. hidden markdown validation errors by file \(showing all hidden source files\): docs\/alpha\.md \(\+1\), docs\/bravo\.md \(\+1\), docs\/charlie\.md \(\+1\), docs\/delta\.md \(\+1\), docs\/echo\.md \(\+1\), docs\/foxtrot\.md \(\+1\)\./,
  });

  await runCase('missing-shared-schema', {
    expectSuccess: false,
    expectedText:
      /Missing required file: skills\/shared\/schemas\/agent-metadata\.schema\.json/,
  });

  await runCase('valid-minimal', {
    args: ['--markdown-hidden-file-limit', 'abc'],
    expectSuccess: false,
    expectedText: /--markdown-hidden-file-limit must be a non-negative integer/,
  });

  await runCase('valid-minimal', {
    env: {
      SKILL_VALIDATOR_MAX_HIDDEN_MARKDOWN_FILES: 'abc',
    },
    expectSuccess: false,
    expectedText:
      /SKILL_VALIDATOR_MAX_HIDDEN_MARKDOWN_FILES must be a non-negative integer/,
  });

  console.log('Validator fixture checks passed.');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
