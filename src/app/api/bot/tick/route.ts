import { NextRequest, NextResponse } from "next/server";
import type { LiquidityConfig } from "@/types";
import { planLiquidity } from "@/lib/planLiquidity";
import { mockSnapshot } from "@/lib/mock";
import { getLiquiditySnapshot } from "@/lib/iol/liquidity";

export async function POST(request: NextRequest) {
  try {
    let body: { reservePct?: number; maxPerOrder?: number } = {};

    try {
      body = await request.json();
    } catch {
      body = {};
    }

    // Seguridad obligatoria: nunca enviar órdenes reales desde la demo.
    const config: LiquidityConfig = {
      reservePct: body.reservePct ?? 20,
      maxPerOrder: body.maxPerOrder ?? 300_000,
      dryRun: true,
    };

    let snapshot = mockSnapshot;
    let source: "MOCK" | "IOL" = "MOCK";

    try {
      snapshot = await getLiquiditySnapshot();
      source = "IOL";
    } catch {
      // Si IOL no autentica, usamos datos ficticios para la demo.
    }

    const plan = planLiquidity(snapshot, config);

    return NextResponse.json({
      at: new Date().toISOString(),
      dryRun: true,
      source,
      plan,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "IOL tick failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
