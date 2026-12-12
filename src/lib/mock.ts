import type { LiquiditySnapshot } from "@/types";

export const mockSnapshot: LiquiditySnapshot = {
  balance: {
    currency: "ARS",
    totals: { t0: 800000, t1: 1050000, t2: 1050000, t3: 1050000 },
    available: { t0: 600000, t1: 850000, t2: 850000, t3: 850000 },
    committed: { t0: 200000, t1: 200000, t2: 200000, t3: 200000 },
  },
  pending: [
    { id: "p1", label: "Venta GGAL", settlementDate: "2026-12-15", amount: 250000, currency: "ARS" },
    { id: "p2", label: "Caución colocada", settlementDate: "2026-12-18", amount: 200000, currency: "ARS" },
  ],
  terms: [
    { termId: 1, days: 1, dueDate: "2026-12-15", min: 10000, max: 5000000 },
    { termId: 7, days: 7, dueDate: "2026-12-21", min: 10000, max: 5000000 },
    { termId: 14, days: 14, dueDate: "2026-12-28", min: 10000, max: 5000000 },
  ],
  quotes: [
    { termId: 1, bidRate: 31, bidAmount: 2000000, askRate: 34, askAmount: 1500000 },
    { termId: 7, bidRate: 33, bidAmount: 1200000, askRate: 36, askAmount: 900000 },
    { termId: 14, bidRate: 34, bidAmount: 800000, askRate: 37, askAmount: 600000 },
  ],
};