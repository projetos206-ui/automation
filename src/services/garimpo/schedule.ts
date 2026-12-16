/**
 * Horários do garimpo automático (horário de Brasília, UTC-3, sem horário de verão):
 *  - todo dia às 9h e às 21h;
 *  - meia-noite nas datas duplas (1/1, 2/2, ... 12/12), dias de mega promoção da Shopee.
 *
 * O cron chama o endpoint a cada 5 minutos. Dentro de uma janela, cada regra roda uma vez
 * (as que já rodaram desde o início da janela ficam de fora); fora dela, só a limpeza roda.
 * A janela é larga porque cada chamada só cabe ~45 s e o GitHub às vezes atrasa o agendamento.
 */
const UTC_OFFSET_HOURS = -3;
const DAILY_HOURS = [9, 21];
export const FETCH_WINDOW_MS = 2 * 60 * 60 * 1000;

/** Partes da data no horário de Brasília. */
function brtParts(date: Date) {
  const local = new Date(date.getTime() + UTC_OFFSET_HOURS * 3_600_000);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

/** Instante (UTC) de um horário de Brasília. */
function brtInstant(year: number, month: number, day: number, hour: number) {
  return new Date(Date.UTC(year, month - 1, day, hour - UTC_OFFSET_HOURS));
}

/** Horários de início do garimpo num dia (de Brasília). */
function startsOnDay(year: number, month: number, day: number) {
  const hours = day === month ? [0, ...DAILY_HOURS] : DAILY_HOURS;
  return hours.map((h) => brtInstant(year, month, day, h));
}

/** Início da janela de garimpo em andamento, ou null se agora não é horário de buscar. */
export function currentFetchWindow(now = new Date()): Date | null {
  // A janela pode ter começado no dia anterior (ex.: 21h + 2 h passa da meia-noite).
  for (const ref of [now, new Date(now.getTime() - FETCH_WINDOW_MS)]) {
    const { year, month, day } = brtParts(ref);
    const started = startsOnDay(year, month, day)
      .filter((s) => s <= now && now.getTime() - s.getTime() < FETCH_WINDOW_MS)
      .pop();
    if (started) return started;
  }
  return null;
}

/** Próximo horário de garimpo (para mostrar na tela e no log). */
export function nextFetchStart(now = new Date()): Date {
  for (let i = 0; i < 3; i++) {
    const { year, month, day } = brtParts(new Date(now.getTime() + i * 86_400_000));
    const next = startsOnDay(year, month, day).find((s) => s > now);
    if (next) return next;
  }
  throw new Error("Sem próximo horário de garimpo"); // não acontece: todo dia tem 9h e 21h
}
