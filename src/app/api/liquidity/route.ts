import { NextResponse } from "next/server";
import { IolApiError } from "@/lib/iol/client";
import { getLiquiditySnapshot } from "@/lib/iol/liquidity";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getLiquiditySnapshot());
  } catch (error) {
    const status = error instanceof IolApiError ? (error.status >= 500 ? 502 : error.status) : 502;
    const message = error instanceof Error ? error.message : "IOL liquidity request failed";
    return NextResponse.json({ error: message }, { status });
  }
}
