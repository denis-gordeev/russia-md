import { marked } from 'marked';
import { rehype } from 'rehype';
import rehypeExternalLinks from 'rehype-external-links';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';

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
  });

export function renderMarkdown(markdown) {
  const html = marked.parse(markdown, { async: false, breaks: true });
  return String(processor.processSync(html));
}
