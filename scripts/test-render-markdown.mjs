import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMarkdown } from '../src/utils/render-markdown.mjs';

test('strips active HTML and unsafe destinations from rendered Markdown', () => {
  const html = renderMarkdown(`
<script type="text/plain">script contents</script>

<iframe src="https://example.test/embedded"></iframe>

<img src="/image.png" onerror="" alt="Image">

<a href="javascript&#58;void(0)">raw link</a>

[Markdown link](javascript:void(0))
`);

  assert.doesNotMatch(html, /<script|script contents|<iframe|onerror=|href=/i);
  assert.match(html, /<img src="\/image\.png" alt="Image" loading="lazy">/);
  assert.match(html, /raw link/);
  assert.match(html, /Markdown link/);
});

test('preserves links, link formatting, escaped attributes and fenced code', () => {
  const html = renderMarkdown(`
[**External**](https://example.test) [Internal](/history#timeline)

![Image "caption"](/image.png 'A "quoted" title')

\`\`\`html
<script type="text/plain">example</script>
\`\`\`
`);

  assert.match(
    html,
    /<a href="https:\/\/example\.test" rel="noopener noreferrer" target="_blank"><strong>External<\/strong><\/a>/,
  );
  assert.match(html, /<a href="\/history#timeline">Internal<\/a>/);
  assert.match(html, /alt="Image &#x22;caption&#x22;"/);
  assert.match(html, /title="A &#x22;quoted&#x22; title"/);
  assert.match(html, /<code class="language-html">&#x3C;script/);
});
