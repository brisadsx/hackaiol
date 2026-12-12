"use client";
import { useEffect, useState } from "react";
import { planLiquidity } from "@/lib/planLiquidity";
import { mockSnapshot } from "@/lib/mock";
import type { LiquiditySnapshot, TickResult } from "@/types";

const formatMoney = (n: number, currency: "ARS" | "USD" = "ARS") =>
  n.toLocaleString("es-AR", { style: "currency", currency, maximumFractionDigits: 0 });

const buckets = [
  { key: "t0", label: "Disponible hoy (T0)" },
  { key: "t1", label: "Mañana (T+1)" },
  { key: "t2", label: "En 2 días (T+2)" },
  { key: "t3", label: "En 3 días (T+3)" },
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
  const config = { reservePct: 20, maxPerOrder: 300000, dryRun };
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
      // Fallback local en dryRun o aviso de error si estaba en modo real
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

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">¿Dónde está mi dinero?</h1>
          <p className="text-sm opacity-70">
            Radar de liquidez T0–T3 y colocación automática en cauciones ({currency})
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading}
          className="rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/5 disabled:opacity-50"
        >
          {loading ? "Actualizando..." : "Actualizar"}
        </button>
      </header>

      {isMock && (
        <p className="rounded-lg border border-yellow-400/40 bg-yellow-400/10 p-3 text-sm text-yellow-200">
          Datos de ejemplo: no se pudo leer el simulador (`/api/liquidity`).
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {buckets.map((b) => (
          <div key={b.key} className="rounded-xl border border-white/10 p-4">
            <p className="text-xs opacity-70">{b.label}</p>
            <p className="mt-1 text-lg font-semibold">
              {formatMoney(balance.available[b.key], currency)}
            </p>
            <p className="text-xs opacity-60">
              Comprometido {formatMoney(balance.committed[b.key], currency)}
            </p>
          </div>
        ))}
      </section>

      <section className="space-y-4 rounded-xl border border-white/10 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Recomendación del motor</h2>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!dryRun}
              onChange={(e) => setDryRun(!e.target.checked)}
              className="h-4 w-4 accent-emerald-400"
            />
            <span>{dryRun ? "Modo simulación (dryRun)" : "Modo operar real (simulador IOL)"}</span>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3 text-sm">
          <div className="rounded-lg border border-white/10 p-3">
            <p className="text-xs opacity-65">Saldo ocioso (T0)</p>
            <p className="mt-0.5 font-semibold">{formatMoney(plan.idle, currency)}</p>
          </div>
          <div className="rounded-lg border border-white/10 p-3">
            <p className="text-xs opacity-65">Reserva ({config.reservePct}%)</p>
            <p className="mt-0.5 font-semibold">{formatMoney(plan.reserve, currency)}</p>
          </div>
          <div className="rounded-lg border border-white/10 p-3">
            <p className="text-xs opacity-65">Prestable (máx {formatMoney(config.maxPerOrder, currency)})</p>
            <p className="mt-0.5 font-semibold text-emerald-300">
              {formatMoney(plan.lendable, currency)}
            </p>
          </div>
        </div>

        {plan.chosen ? (
          <div className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-4">
            <p className="text-base font-medium">
              Parado perdés {formatMoney(0, currency)} hoy (costo de oportunidad{" "}
              {formatMoney(plan.chosen.expectedReturn, currency)}), en caución a{" "}
              {plan.chosen.days} {plan.chosen.days === 1 ? "día" : "días"} ({plan.chosen.rate}% TNA){" "}
              ganás{" "}
              <span className="font-bold text-emerald-300">
                {formatMoney(plan.chosen.expectedReturn, currency)}
              </span>
              .
            </p>
            <p className="mt-1 text-xs opacity-75">
              Colocando {formatMoney(plan.chosen.amount, currency)} (plazo ID #{plan.chosen.termId})
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-200">
            Bot frenado: {plan.blockedBy ?? "No hay opciones válidas."}
          </div>
        )}

        {plan.options.length > 0 && (
          <div className="space-y-1 text-xs">
            <p className="font-medium opacity-75">Opciones evaluadas</p>
            <div className="grid gap-2 md:grid-cols-3">
              {plan.options.map((opt) => (
                <div
                  key={opt.termId}
                  className={`rounded-lg border p-2.5 ${
                    plan.chosen?.termId === opt.termId
                      ? "border-emerald-400/50 bg-emerald-400/5"
                      : "border-white/10"
                  }`}
                >
                  <p className="font-semibold">
                    {opt.days} {opt.days === 1 ? "día" : "días"} · {opt.rate}% TNA
                  </p>
                  <p className="opacity-75">
                    Monto {formatMoney(opt.amount, currency)} → +{formatMoney(opt.expectedReturn, currency)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleTick}
            disabled={tickLoading}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-black disabled:opacity-50 ${
              dryRun ? "bg-sky-400 hover:bg-sky-300" : "bg-emerald-400 hover:bg-emerald-300"
            }`}
          >
            {tickLoading
              ? "Ejecutando..."
              : dryRun
                ? "Simular tick (dryRun)"
                : "Ejecutar orden en simulador"}
          </button>
          {!dryRun && (
            <span className="text-xs text-amber-300">
              Atención: enviará una orden real al simulador vía /api/bot/tick.
            </span>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-white/10 p-4">
        <h2 className="mb-2 font-semibold">Próximas acreditaciones</h2>
        {pending.length === 0 ? (
          <p className="text-sm opacity-60">Sin movimientos pendientes.</p>
        ) : (
          pending.map((p) => (
            <div key={p.id} className="flex justify-between border-t border-white/10 py-2 text-sm">
              <span>{p.label}</span>
              <span>
                {p.settlementDate} · {formatMoney(p.amount, currency)}
              </span>
            </div>
          ))
        )}
      </section>

      <section className="rounded-xl border border-white/10 p-4">
        <h2 className="mb-2 font-semibold">Registro del bot</h2>
        {logs.length === 0 ? (
          <p className="text-sm opacity-60">
            Todavía no ejecutaste ningún tick. Probá primero en modo simulación (dryRun).
          </p>
        ) : (
          <div className="space-y-2">
            {logs.map((log, i) => (
              <div key={`${log.at}-${i}`} className="border-t border-white/10 pt-2 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium">
                    {log.dryRun ? "[dryRun]" : "[REAL]"}{" "}
                    {log.plan.chosen
                      ? `Caución ${log.plan.chosen.days}d (${log.plan.chosen.rate}%) por ${formatMoney(log.plan.chosen.amount, currency)}`
                      : `Frenado: ${log.plan.blockedBy ?? "sin opción"}`}
                  </span>
                  <span className="text-xs opacity-60">
                    {new Date(log.at).toLocaleTimeString("es-AR")}
                  </span>
                </div>
                {log.sent?.orderId && (
                  <p className="text-xs text-emerald-300">Orden enviada: #{log.sent.orderId}</p>
                )}
                {log.sent?.error && (
                  <p className="text-xs text-rose-300">Error: {log.sent.error}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
