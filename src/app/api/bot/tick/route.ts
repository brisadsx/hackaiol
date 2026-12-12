import { NextRequest, NextResponse } from "next/server";
import type { LiquidityConfig, TickResult } from "@/types";
import { planLiquidity } from "@/lib/planLiquidity";
import { IolApiError } from "@/lib/iol/client";
import {
  createRepo,
  getLiquiditySnapshot,
  getRepoOperationStatus,
} from "@/lib/iol/liquidity";


export async function POST(request: NextRequest) {
  try {
    let body: Partial<LiquidityConfig> = {};
    try {
      body = (await request.json()) as Partial<LiquidityConfig>;
    } catch {
      body = {};
    }

    const config: LiquidityConfig = {
      reservePct: body.reservePct ?? 20,
      maxPerOrder: body.maxPerOrder ?? 1_000_000,
      dryRun: body.dryRun ?? true,
    };

    const snapshot = await getLiquiditySnapshot();
    const plan = planLiquidity(snapshot, config);
    const result: TickResult = {
      at: new Date().toISOString(),
      dryRun: config.dryRun,
      plan,
    };

    if (!config.dryRun && plan.chosen) {
      const chosen = plan.chosen;
      const idempotencyKey = crypto.randomUUID();
      const created = await createRepo(
        {
          term_id: chosen.termId,
          currency: "ARS",
          rate: chosen.rate,
          amount: Math.min(chosen.amount, config.maxPerOrder),
          price_type: "limit",
        },
        idempotencyKey,
      );

      try {
        const statuses = await getRepoOperationStatus(created.orderId);
        const status = statuses.find((item) => item.orderId === created.orderId);
        result.sent = status
          ? { orderId: created.orderId }
          : { orderId: created.orderId, error: "Orden enviada; estado aún pendiente de confirmación" };
      } catch {
        result.sent = {
          orderId: created.orderId,
          error: "Orden enviada; no se pudo consultar el estado inmediatamente",
        };
      }
    }

    return NextResponse.json(result);
  } catch (error) {
    const status = error instanceof IolApiError ? (error.status >= 500 ? 502 : error.status) : 502;
    const message = error instanceof Error ? error.message : "IOL tick failed";
    return NextResponse.json({ error: message }, { status });
  }
}
