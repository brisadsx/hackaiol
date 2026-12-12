"use client";
import { useEffect, useState } from "react";
import { mockSnapshot } from "@/lib/mock";
import { planLiquidity } from "@/lib/planLiquidity";
import type { LiquiditySnapshot, TickResult } from "@/types";

const formatMoney = (n: number, currency: "ARS" | "USD" = "ARS", decimals = 0) =>
  n.toLocaleString("es-AR", {
    style: "currency",
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const BUCKETS = [
  { key: "t0", code: "T+0", label: "Disponible hoy" },
  { key: "t1", code: "T+1", label: "Acredita mañana" },
  { key: "t2", code: "T+2", label: "Acredita en 48h" },
  { key: "t3", code: "T+3", label: "Acredita en 72h" },
] as const;

async function fetchLiquiditySnapshot(signal?: AbortSignal): Promise<LiquiditySnapshot> {
  const r = await fetch("/api/liquidity", { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as LiquiditySnapshot;
}

export default function Home() {
  const [data, setData] = useState<LiquiditySnapshot>(mockSnapshot);
  const [loading, setLoading] = useState(true);
  const [isMock, setIsMock] = useState(false);
  const [reservePct, setReservePct] = useState(20);
  const [maxPerOrder, setMaxPerOrder] = useState(300_000);
  const [dryRun, setDryRun] = useState(true);
  const [tickLoading, setTickLoading] = useState(false);
  const [logs, setLogs] = useState<TickResult[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetchLiquiditySnapshot(controller.signal)
      .then((d) => {
        setData(d);
        setIsMock(false);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setData(mockSnapshot);
        setIsMock(true);
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      const d = await fetchLiquiditySnapshot();
      setData(d);
      setIsMock(false);
    } catch {
      setData(mockSnapshot);
      setIsMock(true);
    } finally {
      setLoading(false);
    }
  };

  const { balance, pending } = data;
  const currency = balance.currency;
  const config = { reservePct, maxPerOrder, dryRun };
  const plan = planLiquidity(data, config);

  const handleTick = async () => {
    setTickLoading(true);
    try {
      const r = await fetch("/api/bot/tick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const res: TickResult = await r.json();
      setLogs((prev) => [res, ...prev]);
    } catch {
      const fallback: TickResult = {
        at: new Date().toISOString(),
        dryRun,
        plan,
        sent: dryRun ? undefined : { error: "Endpoint /api/bot/tick no disponible" },
      };
      setLogs((prev) => [fallback, ...prev]);
    } finally {
      setTickLoading(false);
    }
  };

  const isOperable = plan.chosen !== null;
  const maxBucketTotal = Math.max(
    1,
    ...BUCKETS.map((b) => Math.max(balance.totals[b.key], balance.available[b.key] + balance.committed[b.key])),
  );

  return (
    <div className="eva-grid relative min-h-screen overflow-x-hidden">
      <div className="eva-scanlines pointer-events-none fixed inset-0 z-10 opacity-35" />

      <main className="relative z-20 mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {/* TOP NERV HUD BAR */}
        <header className="eva-cut border border-[#ff8c00]/50 bg-[#0b0d11]/95">
          <div className="eva-stripes-amber flex flex-wrap items-center justify-between gap-2 border-b border-[#ff8c00]/40 px-4 py-1.5 font-mono text-[11px] tracking-[0.18em] text-[#ffb347] uppercase">
            <span>NERV // MAGI-04 LIQUIDITY RADAR</span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isMock ? "animate-pulse bg-[#ff8c00]" : "bg-[#38ff8c]"
                  }`}
                />
                {loading ? "SYNCING..." : isMock ? "LINK: MOCK FALLBACK" : "LINK: IOL SIMULATOR"}
              </span>
              <span>DIVISA: {currency}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-[#f7f2e8] sm:text-3xl">
                ¿Dónde está mi dinero?
              </h1>
              <p className="mt-0.5 text-sm text-[#c8bfb0]">
                Liquidez disponible T0–T3 y colocación automática de saldo ocioso en cauciones.
              </p>
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="eva-cut cursor-pointer border border-[#ff8c00]/70 bg-[#ff8c00]/15 px-4 py-2 font-mono text-xs font-bold tracking-widest text-[#ffb347] uppercase transition hover:bg-[#ff8c00]/25 disabled:opacity-50"
            >
              {loading ? "ESCANEANDO..." : "↻ ACTUALIZAR TELEMETRÍA"}
            </button>
          </div>
        </header>

        {isMock && (
          <div className="flex items-center justify-between gap-3 border-l-4 border-[#ff8c00] bg-[#ff8c00]/10 px-4 py-2.5 font-mono text-xs text-[#ffd08a]">
            <span>
              [AVISO // MODO DEMO] No se pudo conectar a <code>/api/liquidity</code>. Mostrando{" "}
              <code>mockSnapshot</code> de referencia.
            </span>
          </div>
        )}

        {/* SECTION 01: T0 - T3 TIMELINE */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between font-mono text-xs tracking-[0.16em] text-[#ff8c00] uppercase">
            <span>01 // LÍNEA DE TIEMPO DE LIQUIDACIÓN</span>
            <span className="text-[#9e9587]">SOLO SE OPERA SOBRE DISPONIBLE T+0</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {BUCKETS.map((b, idx) => {
              const avail = balance.available[b.key];
              const comm = balance.committed[b.key];
              const availPct = Math.min(100, Math.round((avail / maxBucketTotal) * 100));
              const commPct = Math.min(100 - availPct, Math.round((comm / maxBucketTotal) * 100));
              const isToday = idx === 0;

              return (
                <div
                  key={b.key}
                  className={`eva-cut border p-4 transition ${
                    isToday
                      ? "border-[#38ff8c]/55 bg-[#0a130e]/90"
                      : "border-[#ff8c00]/30 bg-[#0b0d11]/90"
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[11px] uppercase">
                    <span className={isToday ? "font-bold text-[#38ff8c]" : "text-[#ff9f1c]"}>
                      {b.code} · {b.label}
                    </span>
                    {isToday && (
                      <span className="border border-[#38ff8c]/50 bg-[#38ff8c]/10 px-1.5 py-0.5 text-[10px] text-[#38ff8c]">
                        OPERABLE
                      </span>
                    )}
                  </div>

                  <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#f7f2e8] tabular-nums">
                    {formatMoney(avail, currency)}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-[#a99f91] tabular-nums">
                    Comprometido: <span className="text-[#ffb347]">{formatMoney(comm, currency)}</span>
                  </p>

                  {/* Proportional liquidity bar */}
                  <div className="mt-3 h-1.5 w-full overflow-hidden bg-white/10">
                    <div className="flex h-full w-full">
                      <div
                        className={isToday ? "bg-[#38ff8c]" : "bg-[#48cae4]"}
                        style={{ width: `${availPct}%` }}
                      />
                      <div className="bg-[#ff8c00]" style={{ width: `${commPct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 02: MAGI DECISION ENGINE + EXECUTION SWITCH */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* LEFT 2 COLS: MAGI RECOMMENDATION */}
          <div className="eva-cut space-y-4 border border-[#ff8c00]/45 bg-[#0b0d11]/95 p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <p className="font-mono text-[11px] tracking-[0.16em] text-[#ff8c00] uppercase">
                  02 // NÚCLEO DE DECISIÓN MAGI
                </p>
                <h2 className="text-lg font-bold text-[#f7f2e8]">
                  Recomendación para tu saldo ocioso
                </h2>
              </div>

              <span
                className={`border px-2.5 py-1 font-mono text-xs font-bold tracking-widest uppercase ${
                  isOperable
                    ? "border-[#38ff8c]/60 bg-[#38ff8c]/15 text-[#38ff8c]"
                    : "border-[#ff2e4c]/60 bg-[#ff2e4c]/15 text-[#ff6b81]"
                }`}
              >
                {isOperable ? "STATUS: NOMINAL" : "STATUS: FRENADO"}
              </span>
            </div>

            {/* 3 MAGI nodes: Idle / Reserve / Lendable */}
            <div className="grid grid-cols-3 gap-2.5 font-mono">
              <div className="border border-white/10 bg-black/40 p-3">
                <p className="text-[10px] tracking-wider text-[#9e9587] uppercase">
                  MELCHIOR · OCIOSO T0
                </p>
                <p className="mt-1 text-base font-bold text-[#f7f2e8] tabular-nums sm:text-lg">
                  {formatMoney(plan.idle, currency)}
                </p>
              </div>
              <div className="border border-[#ff8c00]/30 bg-black/40 p-3">
                <p className="text-[10px] tracking-wider text-[#ff9f1c] uppercase">
                  BALTHASAR · RESERVA ({reservePct}%)
                </p>
                <p className="mt-1 text-base font-bold text-[#ffb347] tabular-nums sm:text-lg">
                  {formatMoney(plan.reserve, currency)}
                </p>
              </div>
              <div className="border border-[#38ff8c]/35 bg-[#09140e]/60 p-3">
                <p className="text-[10px] tracking-wider text-[#38ff8c] uppercase">
                  CASPER · PRESTABLE
                </p>
                <p className="mt-1 text-base font-bold text-[#38ff8c] tabular-nums sm:text-lg">
                  {formatMoney(plan.lendable, currency)}
                </p>
              </div>
            </div>

            {/* Hero recommendation or Block reason */}
            {plan.chosen ? (
              <div className="border-l-4 border-[#38ff8c] bg-[#38ff8c]/10 p-4">
                <p className="font-mono text-[11px] tracking-widest text-[#38ff8c] uppercase">
                  PROYECCIÓN DE RENDIMIENTO
                </p>
                <p className="mt-1 text-base leading-relaxed font-medium text-[#f7f2e8]">
                  Dejando el dinero parado perdés{" "}
                  <span className="font-mono font-bold text-[#ffb347] tabular-nums">
                    {formatMoney(plan.chosen.expectedReturn, currency, 2)}
                  </span>{" "}
                  de costo de oportunidad; colocándolo en caución a{" "}
                  <span className="font-mono font-bold text-[#48cae4]">
                    {plan.chosen.days} {plan.chosen.days === 1 ? "día" : "días"}
                  </span>{" "}
                  ({plan.chosen.rate}% TNA) ganás{" "}
                  <span className="font-mono text-lg font-extrabold text-[#38ff8c] tabular-nums">
                    +{formatMoney(plan.chosen.expectedReturn, currency, 2)}
                  </span>
                  .
                </p>
                <p className="mt-1.5 font-mono text-xs text-[#b8afa2]">
                  Orden sugerida: {formatMoney(plan.chosen.amount, currency)} · Plazo ID #
                  {plan.chosen.termId}
                </p>
              </div>
            ) : (
              <div className="border-l-4 border-[#ff2e4c] bg-[#ff2e4c]/12 p-4">
                <p className="font-mono text-[11px] tracking-widest text-[#ff6b81] uppercase">
                  FRENO DE SEGURIDAD ACTIVO
                </p>
                <p className="mt-1 text-sm font-medium text-[#ffd6dc]">
                  {plan.blockedBy ?? "No hay opciones operables con las condiciones actuales."}
                </p>
              </div>
            )}

            {/* Term options */}
            {plan.options.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-[11px] tracking-wider text-[#9e9587] uppercase">
                  CURVA DE PLAZOS EVALUADA
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {plan.options.map((opt) => {
                    const selected = plan.chosen?.termId === opt.termId;
                    return (
                      <div
                        key={opt.termId}
                        className={`border p-3 font-mono transition ${
                          selected
                            ? "border-[#38ff8c] bg-[#38ff8c]/10"
                            : "border-white/10 bg-black/30"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#f7f2e8]">
                            {opt.days} {opt.days === 1 ? "DÍA" : "DÍAS"}
                          </span>
                          {selected && (
                            <span className="bg-[#38ff8c] px-1.5 py-0.5 text-[10px] font-black text-black">
                              ELEGIDO
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm font-bold text-[#48cae4] tabular-nums">
                          {opt.rate}% TNA
                        </p>
                        <p className="mt-0.5 text-xs text-[#b8afa2] tabular-nums">
                          {formatMoney(opt.amount, currency)} →{" "}
                          <span className="text-[#38ff8c]">
                            +{formatMoney(opt.expectedReturn, currency, 2)}
                          </span>
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COL: CONTROLS + EXECUTION SWITCH */}
          <div className="eva-cut flex flex-col justify-between space-y-4 border border-[#ff8c00]/45 bg-[#0b0d11]/95 p-5">
            <div className="space-y-4">
              <div className="border-b border-white/10 pb-3">
                <p className="font-mono text-[11px] tracking-[0.16em] text-[#ff8c00] uppercase">
                  03 // PARÁMETROS & CONTROL
                </p>
                <h2 className="text-lg font-bold text-[#f7f2e8]">Límites del bot</h2>
              </div>

              {/* Reserve % slider */}
              <div className="space-y-1.5 font-mono text-xs">
                <div className="flex justify-between">
                  <label htmlFor="reserve-slider" className="text-[#c8bfb0]">
                    Reserva mínima
                  </label>
                  <span className="font-bold text-[#ffb347]">{reservePct}%</span>
                </div>
                <input
                  id="reserve-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={reservePct}
                  onChange={(e) => setReservePct(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#ff8c00]"
                />
                <div className="flex justify-between text-[10px] text-[#7c7467]">
                  <span>0% (todo prestable)</span>
                  <span>100% (freno)</span>
                </div>
              </div>

              {/* Max per order */}
              <div className="space-y-1.5 font-mono text-xs">
                <div className="flex justify-between">
                  <label htmlFor="max-order-input" className="text-[#c8bfb0]">
                    Tope por orden
                  </label>
                  <span className="font-bold text-[#48cae4] tabular-nums">
                    {formatMoney(maxPerOrder, currency)}
                  </span>
                </div>
                <input
                  id="max-order-input"
                  type="range"
                  min={0}
                  max={1_000_000}
                  step={50_000}
                  value={maxPerOrder}
                  onChange={(e) => setMaxPerOrder(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#48cae4]"
                />
              </div>

              {/* Safety Switch dryRun vs Real */}
              <div
                className={`border p-3 transition ${
                  dryRun
                    ? "border-[#48cae4]/50 bg-[#48cae4]/10"
                    : "eva-stripes-red border-[#ff2e4c]"
                }`}
              >
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={!dryRun}
                    onChange={(e) => setDryRun(!e.target.checked)}
                    className="mt-0.5 h-4 w-4 cursor-pointer accent-[#ff2e4c]"
                  />
                  <div className="font-mono text-xs">
                    <p className="font-bold tracking-wider uppercase">
                      {dryRun ? "MODO SEGURO: DRY-RUN" : "MODO ARMADO: OPERAR SIMULADOR"}
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-80">
                      {dryRun
                        ? "Calcula el plan sin enviar órdenes."
                        : "Enviará la orden real al simulador vía /api/bot/tick."}
                    </p>
                  </div>
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTick}
              disabled={tickLoading}
              className={`eva-cut w-full cursor-pointer py-3 font-mono text-xs font-black tracking-[0.16em] uppercase transition disabled:opacity-50 ${
                dryRun
                  ? "bg-[#48cae4] text-black hover:bg-[#72d6ea]"
                  : "bg-[#ff2e4c] text-white hover:bg-[#ff4d67]"
              }`}
            >
              {tickLoading
                ? "PROCESANDO TICK..."
                : dryRun
                  ? "▶ SIMULAR TICK (DRY-RUN)"
                  : "⚡ EJECUTAR ORDEN EN SIMULADOR"}
            </button>
          </div>
        </section>

        {/* SECTION 03: PENDING + BOT ACTIVITY LOG */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Pending settlements */}
          <div className="eva-cut border border-[#ff8c00]/35 bg-[#0b0d11]/95 p-5">
            <p className="font-mono text-[11px] tracking-[0.16em] text-[#ff8c00] uppercase">
              04 // AGENDA DE ACREDITACIONES
            </p>
            <h2 className="mb-3 text-base font-bold text-[#f7f2e8]">Movimientos pendientes</h2>

            {pending.length === 0 ? (
              <p className="font-mono text-xs text-[#8f877b]">Sin movimientos pendientes.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {pending.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-medium text-[#f7f2e8]">{p.label}</p>
                      <p className="font-mono text-[11px] text-[#8f877b]">
                        Liquida: {p.settlementDate}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#48cae4] tabular-nums">
                      +{formatMoney(p.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bot log */}
          <div className="eva-cut border border-[#ff8c00]/35 bg-[#0b0d11]/95 p-5">
            <p className="font-mono text-[11px] tracking-[0.16em] text-[#ff8c00] uppercase">
              05 // BITÁCORA DEL BOT
            </p>
            <h2 className="mb-3 text-base font-bold text-[#f7f2e8]">Registro de ejecuciones</h2>

            {logs.length === 0 ? (
              <p className="font-mono text-xs text-[#8f877b]">
                Sin ejecuciones aún. Probá &quot;SIMULAR TICK (DRY-RUN)&quot; para ver qué haría
                el bot.
              </p>
            ) : (
              <div className="max-h-60 divide-y divide-white/10 overflow-y-auto pr-1">
                {logs.map((log, i) => (
                  <div key={`${log.at}-${i}`} className="py-2.5 font-mono text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`font-bold ${
                          log.dryRun ? "text-[#48cae4]" : "text-[#ff6b81]"
                        }`}
                      >
                        {log.dryRun ? "[DRY-RUN]" : "[REAL]"}{" "}
                        {log.plan.chosen
                          ? `Caución ${log.plan.chosen.days}d @ ${log.plan.chosen.rate}% (${formatMoney(log.plan.chosen.amount, currency)})`
                          : `FRENADO: ${log.plan.blockedBy ?? "sin opción"}`}
                      </span>
                      <span className="text-[11px] text-[#8f877b]">
                        {new Date(log.at).toLocaleTimeString("es-AR")}
                      </span>
                    </div>
                    {log.sent?.orderId && (
                      <p className="mt-0.5 text-[11px] text-[#38ff8c]">
                        Orden enviada: #{log.sent.orderId}
                      </p>
                    )}
                    {log.sent?.error && (
                      <p className="mt-0.5 text-[11px] text-[#ff6b81]">
                        Error: {log.sent.error}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
