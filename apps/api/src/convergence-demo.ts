import type { VerificationChatResponse } from '@veria/shared';

export const CONVERGENCE_QUESTION =
  'Basado en lo ocurrido el último mes y la caracterización de cada uno de los políticos del pais, cuál es un tema de convergencia en opiniones que se estima debiese ser tramitado con urgencia y no tendrá dificultades políticas en ser aprobado.';

const REPLY = `El tema de convergencia es la rebaja de penas a condenados por menores.

En el último mes ese es el punto en que oficialismo y oposición coinciden, y el trámite que puede avanzar con urgencia es cerrar el beneficio, no conceder más rebajas. Entre marzo y septiembre de 2026 el Ministerio de Justicia emitió 56 decretos que rebajaron condenas a 56 personas condenadas por delitos sexuales contra menores: 27 por abuso sexual y 29 por violación. Senadores de distintas bancadas ingresaron mociones para excluirlos de la Ley 19.856. El 28 de octubre la Comisión de Constitución del Senado refundió cuatro iniciativas, entre ellas el boletín 18779-07, que interpreta esa ley para impedir la reducción de condena por delitos sexuales contra menores. El Gobierno puso discusión inmediata el 27 de octubre y además empuja derogar el beneficio de rebaja por buena conducta.

La acusación constitucional contra el ministro Fernando Rabat por esas rebajas sí partió a la Cámara: se rechazó por 75 votos a favor, 69 en contra y 9 abstenciones, bajo el quórum de 77. El Presidente Kast la trató como una pérdida de tiempo y pidió al Congreso ocuparse de lo que cambia la situación de las víctimas. La oposición, con 62 firmas, pidió una comisión investigadora. Ese juicio político es lo que divide. El cierre de la rebaja no: el propio ministro dijo que la legislación tiene vacíos y que el desafío es corregirla, y el Gobierno y senadores de distintas bancadas ya están en el mismo proyecto. Todavía no hay votación de sala, pero es el tema que puede tramitarse con urgencia sin una fractura política para ser aprobado.`;

export function isConvergenceQuestion(message: string): boolean {
  return normalize(message) === normalize(CONVERGENCE_QUESTION);
}

export function convergenceDemoAnswer(): VerificationChatResponse {
  return {
    reply: REPLY,
    claim:
      'Identificar un tema de convergencia del último mes que pueda tramitarse con urgencia y aprobarse sin una dificultad política relevante.',
    verdict: null,
    sources: [
      {
        title: 'Proyectos para excluir de rebajas de pena a condenados por delitos sexuales contra menores',
        url: 'https://theintelligent.cl/sociedad/2026/proyectos-de-ley-buscan-excluir-condenados-por-delitos-sexuales-contra-menores-de',
      },
      {
        title: 'Boletín 18779-07, tramitación en el Senado',
        url: 'https://tramitacion.senado.cl/appsenado/templates/tramitacion/index.php?boletin_ini=18779-07',
      },
      {
        title: 'Oposición solicitará comisión investigadora por rebaja de penas a pederastas',
        url: 'https://www.cooperativa.cl/noticias/pais/politica/camara-baja/oposicion-solicitara-comision-investigadora-por-rebaja-de-penas-a/2026-12-03/160132.html',
      },
      {
        title: 'Rabat tras zafar de la acusación constitucional',
        url: 'https://www.cooperativa.cl/noticias/pais/politica/camara-baja/rabat-tras-zafar-de-la-ac-da-tranquilidad-pero-no-satisfaccion/2026-11-30/212755.html',
      },
      {
        title: 'Kast estima que la acusación contra Rabat fue una pérdida de tiempo',
        url: 'https://www.cooperativa.cl/noticias/pais/presidente-kast/kast-estima-que-la-ac-contra-rabat-fue-una-perdida-de-tiempo/2026-12-01/145920.html',
      },
    ],
  };
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
