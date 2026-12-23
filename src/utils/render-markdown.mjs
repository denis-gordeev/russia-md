import { marked } from 'marked';
import { rehype } from 'rehype';
import rehypeExternalLinks from 'rehype-external-links';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';

function wrapTables(parent) {
  for (const [index, node] of parent.children.entries()) {
    if (node.type !== 'element') continue;

    wrapTables(node);
    if (node.tagName === 'table') {
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-scroll'], tabIndex: 0 },
        children: [node],
      };
    }
  }
}

const processor = rehype()
  .data('settings', { fragment: true })
  .use(rehypeSanitize, {
    ...defaultSchema,
    required: {
      ...defaultSchema.required,
      img: { ...defaultSchema.required?.img, loading: 'lazy' },
    },
  })
  .use(rehypeExternalLinks, {
    target: '_blank',
    rel: ['noopener', 'noreferrer'],
  })
  .use(() => wrapTables);

export function renderMarkdown(markdown) {
  const html = marked.parse(markdown, { async: false, breaks: true });
  return String(processor.processSync(html));
}
