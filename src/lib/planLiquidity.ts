import type {
  LiquidityConfig,
  LiquidityPlan,
  LiquiditySnapshot,
  RepoOption,
  RepoQuote,
  RepoTerm,
} from "@/types";

export type QuoteSide = "bid" | "ask";

export type PlanLiquidityOptions = {
  /**
   * Punta del libro que aplica al colocador (quien presta dinero).
   * Segun la OpenAPI de IOL (/broker/market-data/repos/quotes):
   * - "ask": tasa solicitada por el tomador (contraparte para ejecucion inmediata al colocar).
   * - "bid": tasa ofrecida por el colocador.
   * Default: "ask".
   */
  rateSide?: QuoteSide;
};

const DAYS_IN_YEAR = 365;

const finiteOrZero = (n: number): number => (Number.isFinite(n) ? n : 0);

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const floor2 = (n: number): number => Math.floor((n + 1e-9) * 100) / 100;

/**
 * Calcula el rendimiento bruto estimado de una caucion: monto * (TNA / 100) * (dias / 365).
 */
export function computeExpectedReturn(amount: number, annualRatePct: number, days: number): number {
  if (amount <= 0 || annualRatePct <= 0 || days <= 0) return 0;
  if (!Number.isFinite(amount) || !Number.isFinite(annualRatePct) || !Number.isFinite(days)) return 0;
  return round2(amount * (annualRatePct / 100) * (days / DAYS_IN_YEAR));
}

function pickQuoteSide(
  quote: RepoQuote | undefined,
  rateSide: QuoteSide,
): { rate: number | null; availableAmount: number | null } {
  if (!quote) return { rate: null, availableAmount: null };
  if (rateSide === "bid") {
    return { rate: quote.bidRate, availableAmount: quote.bidAmount };
  }
  return { rate: quote.askRate, availableAmount: quote.askAmount };
}

type TermReason = "invalid_term" | "no_book" | "insufficient_book" | "out_of_range" | null;

function evaluateTerm(
  term: RepoTerm,
  quote: RepoQuote | undefined,
  lendable: number,
  rateSide: QuoteSide,
): { option: RepoOption | null; reason: TermReason } {
  if (
    !Number.isFinite(term.days) ||
    term.days <= 0 ||
    !Number.isFinite(term.min) ||
    !Number.isFinite(term.max) ||
    term.min < 0 ||
    term.max < term.min
  ) {
    return { option: null, reason: "invalid_term" };
  }

  const { rate, availableAmount } = pickQuoteSide(quote, rateSide);
  if (
    rate === null ||
    availableAmount === null ||
    !Number.isFinite(rate) ||
    !Number.isFinite(availableAmount) ||
    rate <= 0 ||
    availableAmount <= 0
  ) {
    return { option: null, reason: "no_book" };
  }

  if (lendable < term.min) {
    return { option: null, reason: "out_of_range" };
  }

  const amount = floor2(Math.min(lendable, term.max, availableAmount));
  if (amount < term.min || amount <= 0) {
    return { option: null, reason: "insufficient_book" };
  }

  return {
    option: {
      termId: term.termId,
      days: term.days,
      rate,
      amount,
      expectedReturn: computeExpectedReturn(amount, rate, term.days),
    },
    reason: null,
  };
}

function chooseBestOption(options: RepoOption[]): RepoOption | null {
  if (options.length === 0) return null;

  return [...options].sort((a, b) => {
    if (b.rate !== a.rate) return b.rate - a.rate;
    if (a.days !== b.days) return a.days - b.days;
    return b.expectedReturn - a.expectedReturn;
  })[0];
}

/**
 * Motor puro de liquidez: evalua el saldo disponible en T0 (nunca totals),
 * aplica reserva minima y maximo por orden, calcula rendimientos por plazo
 * y aplica frenos obligatorios dejando `blockedBy` cuando no se puede operar.
 */
export function planLiquidity(
  snapshot: LiquiditySnapshot,
  config: LiquidityConfig,
  engineOptions: PlanLiquidityOptions = {},
): LiquidityPlan {
  const rateSide = engineOptions.rateSide ?? "ask";

  // Freno obligatorio: usar siempre available.t0, nunca totals.t0.
  const idle = Math.max(0, round2(finiteOrZero(snapshot.balance?.available?.t0 ?? 0)));
  const clampedReservePct = Math.min(100, Math.max(0, finiteOrZero(config.reservePct)));
  const reserve = round2(idle * (clampedReservePct / 100));
  const afterReserve = Math.max(0, round2(idle - reserve));

  const maxPerOrder = finiteOrZero(config.maxPerOrder);
  const lendable = maxPerOrder > 0 ? Math.max(0, floor2(Math.min(afterReserve, maxPerOrder))) : 0;

  if (idle <= 0) {
    return {
      idle,
      reserve,
      lendable: 0,
      options: [],
      chosen: null,
      blockedBy: "Sin saldo disponible en T0 (no se opera sobre saldo comprometido)",
    };
  }

  if (lendable <= 0) {
    const blockedBy =
      maxPerOrder <= 0
        ? "Máximo por orden debe ser mayor a $0"
        : "Saldo prestable en $0 tras aplicar la reserva mínima";
    return {
      idle,
      reserve,
      lendable: 0,
      options: [],
      chosen: null,
      blockedBy,
    };
  }

  const terms = snapshot.terms ?? [];
  const quotes = snapshot.quotes ?? [];

  if (terms.length === 0 || quotes.length === 0) {
    return {
      idle,
      reserve,
      lendable,
      options: [],
      chosen: null,
      blockedBy: "Sin libro de cauciones disponible (plazos o cotizaciones vacíos)",
    };
  }

  const quotesByTerm = new Map<number, RepoQuote>();
  for (const quote of quotes) {
    quotesByTerm.set(quote.termId, quote);
  }

  const options: RepoOption[] = [];
  let noBookCount = 0;
  let insufficientBookCount = 0;
  let outOfRangeCount = 0;
  let minRequired = Infinity;

  for (const term of terms) {
    const { option, reason } = evaluateTerm(term, quotesByTerm.get(term.termId), lendable, rateSide);
    if (option) {
      options.push(option);
    } else if (reason === "no_book") {
      noBookCount++;
    } else if (reason === "insufficient_book") {
      insufficientBookCount++;
      if (Number.isFinite(term.min) && term.min < minRequired) {
        minRequired = term.min;
      }
    } else if (reason === "out_of_range") {
      outOfRangeCount++;
      if (Number.isFinite(term.min) && term.min < minRequired) {
        minRequired = term.min;
      }
    }
  }

  options.sort((a, b) => a.days - b.days);
  const chosen = chooseBestOption(options);

  if (chosen) {
    return {
      idle,
      reserve,
      lendable,
      options,
      chosen,
    };
  }

  let blockedBy = "No hay plazos operables para las condiciones actuales";
  if (outOfRangeCount > 0) {
    blockedBy = Number.isFinite(minRequired)
      ? `Monto prestable fuera del rango del plazo (mínimo requerido: $${minRequired.toLocaleString("es-AR")})`
      : "Monto prestable fuera del rango permitido por los plazos";
  } else if (insufficientBookCount > 0) {
    blockedBy = Number.isFinite(minRequired)
      ? `Sin liquidez suficiente en el libro para cubrir el mínimo del plazo ($${minRequired.toLocaleString("es-AR")})`
      : "Sin liquidez suficiente en el libro para cubrir el mínimo del plazo";
  } else if (noBookCount > 0) {
    blockedBy = "Sin oferta de contraparte en el libro para los plazos disponibles";
  }

  return {
    idle,
    reserve,
    lendable,
    options,
    chosen: null,
    blockedBy,
  };
}
