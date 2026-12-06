export const billMilestones = [
  'Ingreso',
  'Primer trámite',
  'Segundo trámite',
  'Tercer trámite',
  'Ley',
] as const;

export type BillOutcome = 'active' | 'law' | 'archived' | 'withdrawn' | 'rejected';

export type BillProgress = {
  index: number;
  milestones: typeof billMilestones;
  outcome: BillOutcome;
  label: string;
};

const plain = (status: string) =>
  status
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

function stageIndex(text: string, published: boolean, nearLaw: boolean) {
  if (published || nearLaw) return 4;
  if (
    /\btercer tramite\b|\b3\s*(?:er|°|º)\s*tramite\b|\bcomision mixta\b|\bveto\b|\btribunal constitucional\b/.test(
      text,
    )
  )
    return 3;
  if (/\bsegundo tramite\b|\b2\s*(?:do|°|º)\s*tramite\b/.test(text)) return 2;
  if (/\bprimer tramite\b|\b1\s*(?:er|°|º)\s*tramite\b/.test(text)) return 1;
  return 0;
}

function outcomeOf(text: string, published: boolean): BillOutcome {
  if (published) return 'law';
  if (/\barchiv/.test(text)) return 'archived';
  if (/\bretirad/.test(text)) return 'withdrawn';
  if (
    /\bproyecto rechazad/.test(text) ||
    /\brechazad[oa] (?:en su totalidad|totalmente)\b/.test(text) ||
    /^rechazad/.test(text.trim())
  )
    return 'rejected';
  return 'active';
}

export function billProgress(status: string): BillProgress {
  const text = plain(status);
  const nearLaw =
    /\ba la espera de (?:su )?promulg|\btramite de promulg|\baprobacion presidencial\b|\bpendiente de publicacion\b/.test(
      text,
    );
  const published =
    !nearLaw &&
    /\bpublicad[oa]\b|\bpromulgad[oa]\b|\bdiario oficial\b|\bconvirtio en ley\b|\bquedo como ley\b|\bes ley\b/.test(
      text,
    );
  const index = stageIndex(text, published, nearLaw);
  const outcome = outcomeOf(text, published);
  const label =
    outcome === 'law'
      ? 'Ley'
      : outcome === 'archived'
        ? 'Archivado'
        : outcome === 'withdrawn'
          ? 'Retirado'
          : outcome === 'rejected'
            ? 'Rechazado'
            : index === billMilestones.length - 1
              ? 'A la espera de convertirse en ley'
              : (billMilestones[index] ?? 'En trámite');
  return { index, milestones: billMilestones, outcome, label };
}
