import { readdir, readFile } from 'fs/promises';
import { resolve, join, basename } from 'path';
import matter from 'gray-matter';
import { categoryFolderMapping } from '../utils/categoryConfig';

const siteUrl = 'https://russia-md.ru';

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function GET() {
  const articles: Array<{
    title: string;
    description: string;
    link: string;
    guid: string;
    publishedAt: Date | null;
    category: string;
  }> = [];

  for (const [categorySlug, folderName] of Object.entries(
    categoryFolderMapping,
  )) {
    try {
      const folderPath = resolve(process.cwd(), 'russia-knowledge', folderName);
      const files = await readdir(folderPath);
      const markdownFiles = files
        .filter((file) => file.endsWith('.md') && !file.startsWith('_'))
        .sort();

      for (const file of markdownFiles) {
        try {
          const filePath = join(folderPath, file);
          const fileContent = await readFile(filePath, 'utf-8');
          const { data: frontmatter, content } = matter(fileContent);
          const slug = basename(file, '.md').normalize('NFC');
          const date = new Date(frontmatter.date ?? NaN);
          const description =
            frontmatter.description ||
            content
              .replace(/[\n\r]+/g, ' ')
              .replace(/[#*`>-]/g, '')
              .trim()
              .slice(0, 220);

          // Keep the existing identifier so readers do not republish old items.
          const guid = `${siteUrl}/${categorySlug}/${encodeURIComponent(slug)}`;
          articles.push({
            title: frontmatter.title || slug,
            description,
            link: `${guid}/`,
            guid,
            publishedAt: Number.isNaN(date.getTime()) ? null : date,
            category: categorySlug,
          });
        } catch {}
      }
    } catch {}
  }

  articles.sort(
    (a, b) =>
      (b.publishedAt?.getTime() ?? -Infinity) -
      (a.publishedAt?.getTime() ?? -Infinity),
  );
  // Use the newest article date so rebuilding the same content leaves the feed unchanged.
  const channelDate = articles[0]?.publishedAt?.toUTCString();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Russia.md</title>
    <description>Open-source, AI-friendly knowledge base about Russia.</description>
    <link>${siteUrl}</link>
    <language>en</language>${channelDate ? `\n    <lastBuildDate>${channelDate}</lastBuildDate>` : ''}
    <atom:link href="${siteUrl}/feed.xml" rel="self" type="application/rss+xml" />
${articles
  .slice(0, 50)
  .map(
    (article) => `    <item>
      <title>${escapeXml(article.title)}</title>
      <description>${escapeXml(article.description)}</description>
      <link>${article.link}</link>
      <guid isPermaLink="true">${article.guid}</guid>${article.publishedAt ? `\n      <pubDate>${article.publishedAt.toUTCString()}</pubDate>` : ''}
      <category>${article.category}</category>
    </item>`,
  )
  .join('\n')}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=UTF-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
