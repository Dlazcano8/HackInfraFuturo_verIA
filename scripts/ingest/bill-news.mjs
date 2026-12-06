function matchBulletin(bulletin) {
  const [first, suffix] = bulletin.split('-');
  const prefix = first.length === 5 ? `${first.slice(0, 2)}[. ]?${first.slice(2)}` : first;
  return new RegExp(`\\b${prefix}\\s*-\\s*${suffix}\\b`);
}

export function citedBillNews(bulletin, { title, url, content, date }) {
  if (typeof title !== 'string' || typeof content !== 'string' || !title.trim()) return null;
  let source;
  try {
    source = new URL(url);
  } catch {
    return null;
  }
  if (source.protocol !== 'https:' || source.username || source.password) return null;
  const match = matchBulletin(bulletin);
  const snippet = content
    .split(/\n+|(?<=[.!?])\s+/)
    .map((part) => part.trim().replace(/^[#>]+\s*/, ''))
    .find((part) => part.length >= 25 && match.test(part));
  if (
    !snippet ||
    (!/\bbolet[ií]n\b|\bproyecto\b/i.test(snippet) && !/\bbolet[ií]n\b|\bproyecto\b/i.test(title))
  )
    return null;
  return {
    title: title.trim().slice(0, 220),
    url: source.href,
    summary: snippet.length > 250 ? snippet.slice(0, 247) + '…' : snippet,
    date: typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
  };
}

export async function discoverBillNews(bulletin, apiKey, fetcher = fetch) {
  async function call(endpoint, body) {
    const result = await fetcher(`https://api.firecrawl.dev/v2/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (!result.ok) throw new Error(`Firecrawl ${endpoint}: HTTP ${result.status}`);
    return result.json();
  }
  const search = await call('search', {
    query: `Chile proyecto de ley boletín "${bulletin}"`,
    sources: ['news'],
    limit: 2,
  });
  const pages = await Promise.allSettled(
    (search.data?.news ?? []).slice(0, 2).map(async ({ url, title }) => {
      const target = new URL(url);
      if (target.protocol !== 'https:' || target.username || target.password) return null;
      const page = (
        await call('scrape', { url, formats: ['markdown'], onlyMainContent: true, timeout: 10_000 })
      ).data;
      if (!page || page.metadata?.statusCode >= 400) return null;
      return citedBillNews(bulletin, {
        title: page.metadata?.title || title,
        url: page.metadata?.sourceURL || url,
        content: page.markdown,
        date: (page.metadata?.publishedTime ?? page.metadata?.['article:published_time'])?.slice(
          0,
          10,
        ),
      });
    }),
  );
  return pages.flatMap((outcome) =>
    outcome.status === 'fulfilled' && outcome.value ? [outcome.value] : [],
  );
}

export function mergeBillNews(...groups) {
  const byUrl = new Map();
  for (const item of groups.flat()) {
    if (!byUrl.has(item.url)) byUrl.set(item.url, item);
  }
  return [...byUrl.values()]
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .slice(0, 12);
}
