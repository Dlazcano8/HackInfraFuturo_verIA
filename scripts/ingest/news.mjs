import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const xmlParser = new XMLParser({
  parseTagValue: false,
  processEntities: { enabled: true, maxTotalExpansions: 1000 },
  htmlEntities: true,
});

export function plainText(value) {
  return String(value ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|amp|quot|apos|lt|gt);|&#(?:x[\da-f]+|\d+);/gi, (entity) => {
      const named = {
        '&nbsp;': ' ',
        '&amp;': '&',
        '&quot;': '"',
        '&apos;': "'",
        '&lt;': '<',
        '&gt;': '>',
      };
      if (entity in named) return named[entity];
      if (!entity.startsWith('&#')) return entity;
      const code =
        entity[2].toLowerCase() === 'x'
          ? Number.parseInt(entity.slice(3, -1), 16)
          : Number(entity.slice(2, -1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function newsArticle(feed, { link, title, markup, published }) {
  if (typeof link !== 'string' || !URL.canParse(link)) return null;
  const url = new URL(link);
  const headline = plainText(title);
  const body = plainText(markup).slice(0, 12000);
  if (url.protocol !== 'https:' || !headline || !body) return null;
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (name.startsWith('utm_') || name === 'fbclid') url.searchParams.delete(name);
  }
  url.searchParams.sort();
  const canonical = url.toString();
  const date = new Date(published ?? '');
  const primaryUrls = [...String(markup).matchAll(/href=["'](https:\/\/[^"']+)["']/gi)]
    .map(([, href]) => href)
    .filter(
      (href) =>
        URL.canParse(href) && /(^|\.)(gob\.cl|bcn\.cl|leychile\.cl)$/.test(new URL(href).hostname),
    );
  return {
    id: 'news-' + createHash('sha256').update(canonical).digest('hex'),
    title: headline,
    body,
    url: canonical,
    publishedAt: Number.isNaN(+date) ? null : date,
    metadata: {
      outlet: feed.outlet,
      feedUrl: feed.url,
      primaryUrls: [...new Set(primaryUrls)].slice(0, 10),
    },
  };
}

export function parseFeed(xml, feed) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('RSS inválido');
  }
  const channel = xmlParser.parse(xml).rss?.channel;
  if (!channel) throw new Error('RSS sin canal');
  const items = [channel.item ?? []].flat();
  return items.flatMap((item) => {
    const article = newsArticle(feed, {
      link: item.link,
      title: item.title,
      markup: item['content:encoded'] || item.description,
      published: item.pubDate,
    });
    return article ? [article] : [];
  });
}

export async function ingestFeed(
  feed,
  { fetchFeed, exists, processNews, save, onError, limit = 8 },
) {
  const articles = parseFeed(await fetchFeed(feed.url), feed).slice(0, limit);
  return ingestArticles(articles, { exists, processNews, save, onError });
}

export async function ingestArticles(
  articles,
  { exists, processNews, save, onError, matchPeople, relink },
) {
  let inserted = 0;
  let failed = 0;
  for (const article of articles) {
    try {
      const personIds = matchPeople?.(article);
      if (await exists(article.id)) {
        if (personIds?.length) await relink?.(article.id, personIds);
        continue;
      }
      const analysis = await processNews(article);
      const { body, ...source } = article;
      if (
        await save(
          {
            ...source,
            body: analysis.excerpts.join('\n'),
            metadata: { ...source.metadata, ...analysis, ...(personIds && { personIds }) },
          },
          analysis.excerpts,
        )
      )
        inserted++;
      else if (personIds?.length) await relink?.(article.id, personIds);
    } catch (error) {
      failed++;
      onError?.(error);
    }
  }
  return { candidates: articles.length, inserted, failed };
}
