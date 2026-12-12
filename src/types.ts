export type Bucket = { t0: number; t1: number; t2: number; t3: number };
export type CurrencyBalance = { currency: "ARS" | "USD"; totals: Bucket; available: Bucket; committed: Bucket };
export type PendingItem = { id: string; label: string; settlementDate: string; amount: number; currency: string };
export type RepoTerm = { termId: number; days: number; dueDate: string; min: number; max: number };
export type RepoQuote = { termId: number; bidRate: number | null; bidAmount: number | null; askRate: number | null; askAmount: number | null };

export type LiquiditySnapshot = { balance: CurrencyBalance; pending: PendingItem[]; terms: RepoTerm[]; quotes: RepoQuote[] };
export type LiquidityConfig = { reservePct: number; maxPerOrder: number; dryRun: boolean };
export type RepoOption = { termId: number; days: number; rate: number; amount: number; expectedReturn: number };
export type LiquidityPlan = { idle: number; reserve: number; lendable: number; options: RepoOption[]; chosen: RepoOption | null; blockedBy?: string };
export type TickResult = { at: string; dryRun: boolean; plan: LiquidityPlan; sent?: { orderId?: string; error?: string } };