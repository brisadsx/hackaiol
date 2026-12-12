import type {
  Bucket,
  CurrencyBalance,
  LiquiditySnapshot,
  PendingItem,
  RepoQuote,
  RepoTerm,
} from "@/types";
import { IolApiError, iolRequest } from "./client";

type RawBalances = {
  ars?: {
    currency?: "ARS";
    totals?: Bucket;
    available?: Bucket;
    committed?: Bucket;
  };
};

type RawActivity = {
  id: string;
  activity_type: string;
  settlement_date: string;
  net_amount: number;
  currency: string;
};

type RawTerm = {
  term_id: number;
  term_days: number;
  due_date: string;
  min_amount: number;
  max_amount: number;
};

type RawQuote = {
  position: number;
  bid?: { rate: number; amount: number } | null;
  ask?: { rate: number; amount: number } | null;
};

const ZERO_BUCKET: Bucket = { t0: 0, t1: 0, t2: 0, t3: 0 };

function isoDateWithOffset(daysOffset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
}

export async function checkIolHealth(): Promise<{ status: string; timestamp: string; uptime: number; version: string }> {
  return iolRequest("/health", { authenticated: false });
}

export async function getBalances(): Promise<CurrencyBalance> {
  const data = await iolRequest<RawBalances>("/broker/accounts/AR/balances");
  const ars = data?.ars;
  return {
    currency: "ARS",
    totals: ars?.totals ?? ZERO_BUCKET,
    available: ars?.available ?? ZERO_BUCKET,
    committed: ars?.committed ?? ZERO_BUCKET,
  };
}

export async function getPending(): Promise<PendingItem[]> {
  const startDate = isoDateWithOffset(-30);
  const queryPending = async (endDate: string) => {
    const params = new URLSearchParams({
      start_date: startDate,
      end_date: endDate,
      state: "pending",
    });
    return iolRequest<RawActivity[]>(`/broker/accounts/activities?${params}`);
  };

  let data: RawActivity[];
  try {
    data = await queryPending(isoDateWithOffset(30));
  } catch (error) {
    // Algunos ambientes validan end_date <= hoy; reintenta acotado a hoy si dio 400/422.
    if (error instanceof IolApiError && (error.status === 400 || error.status === 422)) {
      data = await queryPending(isoDateWithOffset(0));
    } else {
      throw error;
    }
  }

  return (Array.isArray(data) ? data : []).map((item) => ({
    id: item.id,
    label: item.activity_type,
    settlementDate: item.settlement_date,
    amount: item.net_amount,
    currency: item.currency,
  }));
}

export async function getRepoTerms(): Promise<RepoTerm[]> {
  const data = await iolRequest<RawTerm[]>("/broker/market-data/repos/terms?currency=ARS");
  return (Array.isArray(data) ? data : []).map((term) => ({
    termId: term.term_id,
    days: term.term_days,
    dueDate: term.due_date,
    min: term.min_amount,
    max: term.max_amount,
  }));
}

export async function getRepoQuotes(terms: RepoTerm[]): Promise<RepoQuote[]> {
  const quotes: RepoQuote[] = [];
  for (const term of terms) {
    const params = new URLSearchParams({ term_id: String(term.termId), currency: "ARS" });
    try {
      const data = await iolRequest<RawQuote[]>(`/broker/market-data/repos/quotes?${params}`);
      const list = Array.isArray(data) ? data : [];
      const position = list.find((item) => item.position === 1) ?? list[0];
      quotes.push({
        termId: term.termId,
        bidRate: position?.bid?.rate ?? null,
        bidAmount: position?.bid?.amount ?? null,
        askRate: position?.ask?.rate ?? null,
        askAmount: position?.ask?.amount ?? null,
      });
    } catch (error) {
      if (error instanceof IolApiError && error.status === 401) throw error;
      quotes.push({
        termId: term.termId,
        bidRate: null,
        bidAmount: null,
        askRate: null,
        askAmount: null,
      });
    }
  }
  return quotes;
}

export async function getLiquiditySnapshot(): Promise<LiquiditySnapshot> {
  const [balance, pending, terms] = await Promise.all([
    getBalances(),
    getPending(),
    getRepoTerms(),
  ]);
  const quotes = await getRepoQuotes(terms);
  return { balance, pending, terms, quotes };
}

export type RepoEstimate = {
  fee_type: string;
  commission_type: string;
  commission_currency: string;
  amount: number;
  vat_amount: number;
};

export type RepoOrderRequest = {
  term_id: number;
  currency: "ARS" | "USD";
  rate?: number;
  amount: number;
  price_type: "limit" | "market";
};

export async function estimateRepo(request: RepoOrderRequest): Promise<RepoEstimate[]> {
  const data = await iolRequest<RepoEstimate[]>("/broker/repos/estimate", {
    method: "POST",
    body: JSON.stringify(request),
  });
  return Array.isArray(data) ? data : [];
}

export async function createRepo(
  request: RepoOrderRequest,
  idempotencyKey = crypto.randomUUID(),
): Promise<{ orderId: string }> {
  const data = await iolRequest<{ order_id: string }>("/broker/repos", {
    method: "POST",
    headers: { "X-Idempotency-Key": idempotencyKey },
    body: JSON.stringify(request),
  });
  return { orderId: data.order_id };
}

export async function cancelRepo(orderId: string): Promise<{ orderId: string; status: string; cancelled: boolean }> {
  const data = await iolRequest<{ order_id: string; status: string; cancelled: boolean }>(
    `/broker/repos/${encodeURIComponent(orderId)}`,
    { method: "DELETE" },
  );
  return { orderId: data.order_id, status: data.status, cancelled: data.cancelled };
}

export async function getRepoOperationStatus(orderId: string): Promise<{ status: string; orderId: string }[]> {
  const params = new URLSearchParams({
    start_date: isoDateWithOffset(-30),
    end_date: isoDateWithOffset(0),
    transaction_id: orderId,
  });
  const data = await iolRequest<Array<{ order_id: string; status: string }>>(
    `/broker/accounts/activities/operations?${params}`,
  );
  return (Array.isArray(data) ? data : []).map((item) => ({
    orderId: item.order_id,
    status: item.status,
  }));
}
