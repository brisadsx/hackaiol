import assert from "node:assert/strict";
import test from "node:test";
import { mockSnapshot } from "./mock.ts";
import { computeExpectedReturn, planLiquidity } from "./planLiquidity.ts";

const baseConfig = {
  reservePct: 20,
  maxPerOrder: 1_000_000,
  dryRun: true,
};

test("calcula saldo ocioso, reserva, prestable y rendimientos sobre mockSnapshot (punta ask tomadora)", () => {
  const plan = planLiquidity(mockSnapshot, baseConfig);

  // Usa available.t0 (600_000), nunca totals.t0 (800_000).
  assert.equal(plan.idle, 600_000);
  assert.equal(plan.reserve, 120_000);
  assert.equal(plan.lendable, 480_000);
  assert.equal(plan.blockedBy, undefined);
  assert.equal(plan.options.length, 3);

  assert.deepEqual(plan.options[0], {
    termId: 1,
    days: 1,
    rate: 34,
    amount: 480_000,
    expectedReturn: computeExpectedReturn(480_000, 34, 1),
  });
  assert.deepEqual(plan.options[1], {
    termId: 7,
    days: 7,
    rate: 36,
    amount: 480_000,
    expectedReturn: computeExpectedReturn(480_000, 36, 7),
  });
  assert.deepEqual(plan.options[2], {
    termId: 14,
    days: 14,
    rate: 37,
    amount: 480_000,
    expectedReturn: computeExpectedReturn(480_000, 37, 14),
  });

  assert.deepEqual(plan.chosen, plan.options[2]);
});

test("respeta maxPerOrder cuando es menor al disponible luego de reserva", () => {
  const plan = planLiquidity(mockSnapshot, {
    reservePct: 20,
    maxPerOrder: 250_000,
    dryRun: true,
  });

  assert.equal(plan.idle, 600_000);
  assert.equal(plan.reserve, 120_000);
  assert.equal(plan.lendable, 250_000);
  assert.equal(plan.chosen?.amount, 250_000);
  assert.equal(plan.chosen?.expectedReturn, computeExpectedReturn(250_000, 37, 14));
});

test("nunca opera sobre saldo comprometido cuando available.t0 es 0", () => {
  const committedOnly = {
    ...mockSnapshot,
    balance: {
      currency: "ARS",
      totals: { t0: 800_000, t1: 800_000, t2: 800_000, t3: 800_000 },
      available: { t0: 0, t1: 0, t2: 0, t3: 0 },
      committed: { t0: 800_000, t1: 800_000, t2: 800_000, t3: 800_000 },
    },
  };

  const plan = planLiquidity(committedOnly, baseConfig);
  assert.equal(plan.idle, 0);
  assert.equal(plan.lendable, 0);
  assert.equal(plan.chosen, null);
  assert.equal(plan.options.length, 0);
  assert.ok(plan.blockedBy);
});

test("bloquea si reserva es 100% o maxPerOrder es 0", () => {
  const fullReserve = planLiquidity(mockSnapshot, { ...baseConfig, reservePct: 100 });
  assert.equal(fullReserve.lendable, 0);
  assert.equal(fullReserve.chosen, null);
  assert.ok(fullReserve.blockedBy);

  const zeroCap = planLiquidity(mockSnapshot, { ...baseConfig, maxPerOrder: 0 });
  assert.equal(zeroCap.lendable, 0);
  assert.equal(zeroCap.chosen, null);
  assert.ok(zeroCap.blockedBy);
});

test("bloquea cuando el libro esta vacio (sin plazos o sin quotes)", () => {
  const noQuotes = { ...mockSnapshot, quotes: [] };
  const plan = planLiquidity(noQuotes, baseConfig);

  assert.equal(plan.chosen, null);
  assert.equal(plan.options.length, 0);
  assert.match(plan.blockedBy ?? "", /libro/i);

  const noTerms = { ...mockSnapshot, terms: [] };
  const planNoTerms = planLiquidity(noTerms, baseConfig);
  assert.equal(planNoTerms.chosen, null);
  assert.match(planNoTerms.blockedBy ?? "", /libro/i);
});

test("bloquea cuando no hay contraparte tomadora en el libro", () => {
  const noCounterparty = {
    ...mockSnapshot,
    quotes: mockSnapshot.quotes.map((q) => ({
      ...q,
      askRate: null,
      askAmount: null,
    })),
  };

  const plan = planLiquidity(noCounterparty, baseConfig);
  assert.equal(plan.chosen, null);
  assert.equal(plan.options.length, 0);
  assert.match(plan.blockedBy ?? "", /contraparte/i);
});

test("bloquea cuando el monto prestable queda debajo del minimo del plazo", () => {
  const lowBalance = {
    ...mockSnapshot,
    balance: {
      ...mockSnapshot.balance,
      totals: { t0: 12_000, t1: 12_000, t2: 12_000, t3: 12_000 },
      available: { t0: 10_000, t1: 10_000, t2: 10_000, t3: 10_000 },
      committed: { t0: 2_000, t1: 2_000, t2: 2_000, t3: 2_000 },
    },
  };

  // available=10_000, reserve 20% -> lendable=8_000 < min(10_000)
  const plan = planLiquidity(lowBalance, baseConfig);
  assert.equal(plan.lendable, 8_000);
  assert.equal(plan.chosen, null);
  assert.match(plan.blockedBy ?? "", /rango|mínimo/i);
});

test("diferencia falta de liquidez en el libro cuando el monto del libro es menor al minimo del plazo", () => {
  const shallowBook = {
    ...mockSnapshot,
    quotes: mockSnapshot.quotes.map((q) => ({
      ...q,
      askAmount: 5_000,
    })),
  };

  const plan = planLiquidity(shallowBook, baseConfig);
  assert.equal(plan.chosen, null);
  assert.match(plan.blockedBy ?? "", /liquidez suficiente en el libro/i);
});

test("limita el monto al volumen de contraparte disponible en el libro", () => {
  const thinBook = {
    ...mockSnapshot,
    quotes: [
      { termId: 1, bidRate: 31, bidAmount: 150_000, askRate: 34, askAmount: 150_000 },
      { termId: 7, bidRate: 33, bidAmount: 100_000, askRate: 36, askAmount: null },
      { termId: 14, bidRate: 34, bidAmount: 100_000, askRate: 37, askAmount: 0 },
    ],
  };

  const plan = planLiquidity(thinBook, baseConfig);
  assert.equal(plan.options.length, 1);
  assert.equal(plan.chosen?.termId, 1);
  assert.equal(plan.chosen?.amount, 150_000);
});

test("en empate de tasa elige el plazo mas corto para conservar liquidez", () => {
  const tieSnapshot = {
    ...mockSnapshot,
    terms: [
      { termId: 1, days: 1, dueDate: "2026-12-13", min: 100_000, max: 5_000_000 },
      { termId: 2, days: 2, dueDate: "2026-12-14", min: 100_000, max: 5_000_000 },
      { termId: 3, days: 3, dueDate: "2026-12-15", min: 100_000, max: 5_000_000 },
    ],
    quotes: [
      { termId: 1, bidRate: 19.5, bidAmount: 1_000_000, askRate: 20.1, askAmount: 1_000_000 },
      { termId: 2, bidRate: 19.4, bidAmount: 1_000_000, askRate: 20.0, askAmount: 1_000_000 },
      { termId: 3, bidRate: 19.5, bidAmount: 1_000_000, askRate: 20.1, askAmount: 1_000_000 },
    ],
  };

  const plan = planLiquidity(tieSnapshot, baseConfig);
  assert.equal(plan.chosen?.termId, 1);
  assert.equal(plan.chosen?.rate, 20.1);
});

test("permite seleccionar punta bid si se requiereexplicitamente", () => {
  const plan = planLiquidity(mockSnapshot, baseConfig, { rateSide: "bid" });
  assert.equal(plan.chosen?.termId, 14);
  assert.equal(plan.chosen?.rate, 34);
});
