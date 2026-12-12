import type {
  CurrencyBalance,
  LiquiditySnapshot,
  PendingItem,
  RepoQuote,
  RepoTerm,
} from "@/types";
import { iolRequest } from "./client";

type RawBucket = { t0: number; t1: number; t2: number; t3: number };
type RawBalances = {
  ars: {
    currency: "ARS";
    totals: RawBucket;
    available: RawBucket;
    committed: RawBucket;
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

export async function getBalances(): Promise<CurrencyBalance> {
  const data = await iolRequest<RawBalances>("/broker/accounts/AR/balances");
  const ars = data.ars;
  return {
    currency: "ARS",
    totals: ars.totals,
    available: ars.available,
    committed: ars.committed,
  };
}

export async function getPending(): Promise<PendingItem[]> {
  const today = new Date();
  const startDate = today.toISOString().slice(0, 10);
  today.setUTCDate(today.getUTCDate() + 90);
  const endDate = today.toISOString().slice(0, 10);
  const params = new URLSearchParams({
    start_date: startDate,
    end_date: endDate,
    state: "pending",
  });
  const data = await iolRequest<RawActivity[]>(`/broker/accounts/activities?${params}`);
  return data.map((item) => ({
    id: item.id,
    label: item.activity_type,
    settlementDate: item.settlement_date,
    amount: item.net_amount,
    currency: item.currency,
  }));
}

export async function getRepoTerms(): Promise<RepoTerm[]> {
  const data = await iolRequest<RawTerm[]>("/broker/market-data/repos/terms?currency=ARS");
  return data.map((term) => ({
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
    const data = await iolRequest<RawQuote[]>(`/broker/market-data/repos/quotes?${params}`);
    const position = data.find((item) => item.position === 1);
    quotes.push({
      termId: term.termId,
      bidRate: position?.bid?.rate ?? null,
      bidAmount: position?.bid?.amount ?? null,
      askRate: position?.ask?.rate ?? null,
      askAmount: position?.ask?.amount ?? null,
    });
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
  return iolRequest<RepoEstimate[]>("/broker/repos/estimate", {
    method: "POST",
    body: JSON.stringify(request),
  });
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
  const today = new Date();
  const startDate = new Date(today);
  startDate.setUTCDate(startDate.getUTCDate() - 30);
  const params = new URLSearchParams({
    start_date: startDate.toISOString().slice(0, 10),
    end_date: today.toISOString().slice(0, 10),
    transaction_id: orderId,
  });
  const data = await iolRequest<Array<{ order_id: string; status: string }>>(
    `/broker/accounts/activities/operations?${params}`,
  );
  return data.map((item) => ({ orderId: item.order_id, status: item.status }));
}
