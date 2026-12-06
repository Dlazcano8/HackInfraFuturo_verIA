import { chat } from '@veria/agents';
import type { Bill } from '@veria/shared';
import { z } from 'zod';

const bulletinPattern = /\b(?:(\d{1,3})[. ](\d{3})|(\d{3,6}))\s*-\s*(\d{2})\b(?!\s*-\s*\d)/g;

export function mentionedBulletins(text: string): string[] {
  return [
    ...new Set(
      [...text.matchAll(bulletinPattern)].map(
        ([, prefix, tail, plain, suffix]) => `${plain ?? prefix + tail!}-${suffix}`,
      ),
    ),
  ];
}

type SearchResult = { url: string | null; title: string; content: string };

export function officialBillCandidates(hits: SearchResult[]): string[] {
  const candidates = new Set<string>();
  for (const hit of hits) {
    if (!hit.url || !URL.canParse(hit.url)) continue;
    const url = new URL(hit.url);
    if (url.protocol !== 'https:' || !/(?:^|\.)(?:camara|senado)\.cl$/.test(url.hostname)) continue;
    const fromUrl = [...url.searchParams].find(([key]) =>
      /^(?:prmboletin|prmnumeroboletin|boletin)$/i.test(key),
    );
    if (fromUrl) {
      for (const bulletin of mentionedBulletins(fromUrl[1])) candidates.add(bulletin);
    } else {
      const mentions = [
        ...`${hit.title}\n${hit.content}`.matchAll(
          /\bbolet[ií]n\s*(?:n\s*[°º.]?\s*)?([\d. ]+\s*-\s*\d{2})\b/gi,
        ),
      ];
      for (const [, raw] of mentions) {
        for (const bulletin of mentionedBulletins(raw!)) candidates.add(bulletin);
      }
    }
  }
  return [...candidates];
}

const commonWords = new Set(
  'proyecto consulta fecha informacion fuente camara senado legislacion tramita tramitacion modifica establece respecto materia estado tramite texto aprobado votacion chile sobre existe actual numero boletin cuando cuales'.split(
    ' ',
  ),
);
function words(text: string) {
  return new Set(
    (
      text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .match(/[a-z]{4,}/g) ?? []
    ).filter((word) => !commonWords.has(word)),
  );
}

export function confirmsBillTitle(
  bill: Pick<Bill, 'title' | 'summary'>,
  question: string,
): boolean {
  const title = words(`${bill.title} ${bill.summary}`);
  const query = words(question);
  return [...query].filter((word) => title.has(word)).length >= 2;
}

const publicSummary = z.object({ summary: z.string().trim().min(15).max(170) });

export async function summarizeWebBill(bill: Bill, runChat = chat): Promise<Bill> {
  try {
    const answer = await runChat(
      [
        {
          role: 'system',
          content:
            'Reescribe el título oficial de un proyecto de ley chileno como una sola oración breve en español claro para la ciudadanía. Empieza con «Propone» o «Busca» y explica la medida principal y a quién afecta si el título lo indica. Usa únicamente información del título. Mantén el carácter de propuesta del proyecto. Omite números de leyes si no son necesarios para entender la medida. Devuelve JSON con el campo summary de máximo 170 caracteres.',
        },
        { role: 'user', content: JSON.stringify({ tituloOficial: bill.title }) },
      ],
      { model: 'fast', maxTokens: 1536, temperature: 0 },
    );
    const { summary } = publicSummary.parse(
      JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')),
    );
    const titleNumbers = new Set(bill.title.match(/\d+/g) ?? []);
    if (
      !/^(?:Propone|Busca) /i.test(summary) ||
      (summary.match(/\d+/g) ?? []).some((n) => !titleNumbers.has(n))
    )
      return bill;
    return { ...bill, summary };
  } catch {
    return bill;
  }
}

export async function storeMissingWebBill(
  bulletin: string,
  operations: {
    find: (bulletin: string) => Promise<Bill | null>;
    load: (bulletin: string) => Promise<Bill>;
    save: (bill: Bill) => Promise<boolean>;
  },
  accepts: (bill: Bill) => boolean = () => true,
): Promise<Bill | null> {
  const known = await operations.find(bulletin);
  if (known) return accepts(known) ? known : null;
  const incoming = await operations.load(bulletin);
  if (incoming.bulletin !== bulletin || !accepts(incoming)) return null;
  if (await operations.save(incoming)) return incoming;
  return operations.find(bulletin);
}
