import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { newsArticle, plainText } from './news.mjs';

const sitemapParser = new XMLParser({ parseTagValue: false });
const within = (article, since, until) =>
  article?.publishedAt && article.publishedAt >= since && article.publishedAt <= until;
const chileDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' });

function cooperativaLinks(xml, archiveUrl, since, until) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw new Error('Sitemap inválido');
  const entries = sitemapParser.parse(xml).urlset?.url;
  if (!entries) throw new Error('Sitemap sin URLs');
  const firstDay = chileDay.format(since);
  const lastDay = chileDay.format(until);
  const origin = new URL(archiveUrl).origin;
  return [
    ...new Set(
      [entries].flat().flatMap(({ loc }) => {
        if (typeof loc !== 'string' || !URL.canParse(loc)) return [];
        const url = new URL(loc);
        if (url.origin !== origin || !/^\/noticias\/(?:pais|economia|mundo)\//.test(url.pathname))
          return [];
        const date = url.pathname.match(/\/(\d{4}-\d{2}-\d{2})\/\d+\.html$/)?.[1];
        // Article creation and publication can differ by a day. Check the exact timestamp on each page.
        const nextDay = date && new Date(`${date}T00:00:00Z`);
        nextDay?.setUTCDate(nextDay.getUTCDate() + 1);
        return date && nextDay.toISOString().slice(0, 10) >= firstDay && date <= lastDay
          ? [loc]
          : [];
      }),
    ),
  ];
}

function readCooperativaArticle(feed, link, html) {
  const title = html.match(/<meta\s+property=["']og:title["']\s+content=(["'])(.*?)\1/is)?.[2];
  const published = html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
  const body = html.match(/<div\b[^>]*\bid=["']cuerpo-ad["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
  const description = html.match(/<meta\s+name=["']description["']\s+content=(["'])(.*?)\1/is)?.[2];
  return newsArticle(feed, {
    link,
    title,
    published,
    markup: plainText(body) ? body : description,
  });
}

export async function archiveArticles(feed, { since, until, fetchText, onError }) {
  if (feed.archive.kind === 'wordpress') {
    const articles = [];
    for (let page = 1; ; page++) {
      const url = new URL(feed.archive.url);
      url.search = new URLSearchParams({
        after: `${chileDay.format(since)}T00:00:00`,
        before: `${chileDay.format(until)}T23:59:59`,
        per_page: '50',
        page: String(page),
        orderby: 'date',
        order: 'desc',
        _fields: 'link,date_gmt,title,content',
      }).toString();
      const { text, headers } = await fetchText(url);
      const posts = JSON.parse(text);
      if (!Array.isArray(posts)) throw new Error('Archivo WordPress inválido');
      for (const post of posts) {
        if (!URL.canParse(post.link) || new URL(post.link).origin !== url.origin) continue;
        const article = newsArticle(feed, {
          link: post.link,
          title: post.title?.rendered,
          markup: post.content?.rendered,
          published: post.date_gmt && `${post.date_gmt}Z`,
        });
        if (within(article, since, until)) articles.push(article);
      }
      const totalPages = Number(headers.get('x-wp-totalpages'));
      if ((totalPages > 0 && page >= totalPages) || posts.length < 50) return articles;
      if (page >= 20) throw new Error('El archivo excede el límite de paginación');
    }
  }
  if (feed.archive.kind !== 'cooperativa') throw new Error('Tipo de archivo desconocido');
  const { text } = await fetchText(feed.archive.url);
  const links = cooperativaLinks(text, feed.archive.url, since, until);
  const articles = [];
  for (let index = 0; index < links.length; index += 5) {
    const batch = await Promise.all(
      links.slice(index, index + 5).map(async (link) => {
        try {
          const { text: html } = await fetchText(link);
          const article = readCooperativaArticle(feed, link, html);
          if (!article?.publishedAt) throw new Error('Artículo sin fecha o texto');
          return article;
        } catch (error) {
          onError(error);
          return null;
        }
      }),
    );
    articles.push(...batch.filter((article) => within(article, since, until)));
  }
  return articles;
}
