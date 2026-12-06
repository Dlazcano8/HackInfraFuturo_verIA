import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const xmlParser = new XMLParser({
  parseTagValue: false,
  processEntities: { enabled: true, maxTotalExpansions: 1000 },
  htmlEntities: true,
});

function plainText(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFeed(xml, feed) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('RSS inválido');
  }
  const channel = xmlParser.parse(xml).rss?.channel;
  if (!channel) throw new Error('RSS sin canal');
  const items = [channel.item ?? []].flat();
  return items.flatMap((item) => {
    if (typeof item.link !== 'string' || !URL.canParse(item.link)) return [];
    const url = new URL(item.link);
    const title = plainText(item.title);
    const markup = item['content:encoded'] || item.description || '';
    const body = plainText(markup).slice(0, 8000);
    if (!url || url.protocol !== 'https:' || !title || !body) return [];
    url.hash = '';
    for (const name of [...url.searchParams.keys()]) {
      if (name.startsWith('utm_') || name === 'fbclid') url.searchParams.delete(name);
    }
    url.searchParams.sort();
    const canonical = url.toString();
    const date = new Date(item.pubDate ?? '');
    const primaryUrls = [...String(markup).matchAll(/href=["'](https:\/\/[^"']+)["']/gi)]
      .map(([, link]) => link)
      .filter(
        (link) =>
          URL.canParse(link) &&
          /(^|\.)(gob\.cl|bcn\.cl|leychile\.cl)$/.test(new URL(link).hostname),
      );
    return [
      {
        id: 'news-' + createHash('sha256').update(canonical).digest('hex'),
        title,
        body,
        url: canonical,
        publishedAt: Number.isNaN(+date) ? null : date,
        metadata: {
          outlet: feed.outlet,
          feedUrl: feed.url,
          primaryUrls: [...new Set(primaryUrls)].slice(0, 10),
        },
      },
    ];
  });
}

export async function ingestFeed(
  feed,
  { fetchFeed, exists, processNews, save, onError, limit = 8 },
) {
  const articles = parseFeed(await fetchFeed(feed.url), feed).slice(0, limit);
  let inserted = 0;
  let failed = 0;
  for (const article of articles) {
    try {
      if (await exists(article.id)) continue;
      const analysis = await processNews(article);
      const { body, ...source } = article;
      if (
        await save(
          {
            ...source,
            body: analysis.excerpts.join('\n'),
            metadata: { ...source.metadata, ...analysis },
          },
          analysis.excerpts,
        )
      )
        inserted++;
    } catch (error) {
      failed++;
      onError?.(error);
    }
  }
  return { candidates: articles.length, inserted, failed };
}
