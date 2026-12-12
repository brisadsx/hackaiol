import { NextRequest, NextResponse } from "next/server";
import { IolApiError, verifyIolAuth } from "@/lib/iol/client";
import { checkIolHealth } from "@/lib/iol/liquidity";


export async function GET(request: NextRequest) {
  const hasCredentials = Boolean(process.env.IOL_USERNAME?.trim() && process.env.IOL_PASSWORD?.trim());
  const checkAuth = request.nextUrl.searchParams.get("auth") === "1";

  try {
    const iol = await checkIolHealth();
    let authenticated: boolean | null = null;
    let authError: string | null = null;

    if (checkAuth) {
      try {
        authenticated = await verifyIolAuth();
      } catch (err) {
        authenticated = false;
        authError = err instanceof Error ? err.message : "Authentication failed";
      }
    }

    return NextResponse.json({
      ok: true,
      hasCredentials,
      baseUrl: (process.env.IOL_BASE_URL?.trim() || "https://api.iolinversiones.com").replace(/\/$/, ""),
      iol,
      ...(checkAuth ? { authenticated, authError } : {}),
    });
  } catch (error) {
    const status = error instanceof IolApiError ? (error.status >= 500 ? 502 : error.status) : 502;
    const message = error instanceof Error ? error.message : "IOL health check failed";
    return NextResponse.json({ ok: false, hasCredentials, error: message }, { status });
  }
}
