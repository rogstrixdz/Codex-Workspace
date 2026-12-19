import type { Plan } from "./types.ts";

// The server is the source of truth for prices. The browser's total is display-only.
// worker-tests/pricing.test.ts fails if this drifts from src/data/content.ts.
export const UNIT_PRICE_CENTS: Record<Exclude<Plan, "custom">, number> = {
  standard: 1000,
  premium: 1500,
  ultra: 2500,
};
export const MAX_QUANTITY = 20;

export function unitPriceCents(plan: Plan): number | null {
  return plan === "custom" ? null : UNIT_PRICE_CENTS[plan];
}

export function formatCents(cents: number): string {
  const dollars = cents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

export const PLAN_NAME: Record<Plan, string> = {
  standard: "Standard",
  premium: "Premium",
  ultra: "Ultra",
  custom: "Custom quote",
};
