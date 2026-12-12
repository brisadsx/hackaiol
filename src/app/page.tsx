import { mockSnapshot } from "@/lib/mock";

const ars = (n: number) =>
  n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });

export default function Home() {
  const { balance, pending } = mockSnapshot;
  const buckets = ["t0", "t1", "t2", "t3"] as const;

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <h1 className="text-3xl font-bold">¿Dónde está mi dinero?</h1>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {buckets.map((k) => (
          <div key={k} className="rounded-xl border border-white/10 p-4">
            <p className="text-xs opacity-70">Disponible {k.toUpperCase()}</p>
            <p className="mt-1 text-lg font-semibold">{ars(balance.available[k])}</p>
            <p className="text-xs opacity-60">Comprometido {ars(balance.committed[k])}</p>
          </div>
        ))}
      </section>

      <section className="rounded-xl border border-white/10 p-4">
        <h2 className="mb-2 font-semibold">Próximas acreditaciones</h2>
        {pending.map((p) => (
          <div key={p.id} className="flex justify-between border-t border-white/10 py-2 text-sm">
            <span>{p.label}</span>
            <span>{p.settlementDate} · {ars(p.amount)}</span>
          </div>
        ))}
      </section>
    </main>
  );
}