import type { LiquidityConfig, LiquidityPlan, LiquiditySnapshot } from "@/types";

export function planLiquidity(
  snapshot: LiquiditySnapshot,
  config: LiquidityConfig,
): LiquidityPlan {
  const idle = snapshot.balance.available.t0;
  const reserve = idle * config.reservePct;
  const lendable = Math.max(0, idle - reserve);
  const options = snapshot.quotes.map((quote) => {
    const term = snapshot.terms.find((item) => item.termId === quote.termId);
    const rate = quote.askRate ?? quote.bidRate;
    return {
      termId: quote.termId,
      days: term?.days ?? 0,
      rate: rate ?? 0,
      amount: lendable,
      expectedReturn: 0,
    };
  }).filter((option) => option.rate > 0);

  return { idle, reserve, lendable, options, chosen: null };
}
