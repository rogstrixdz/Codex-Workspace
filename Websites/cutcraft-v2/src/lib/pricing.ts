import { tiers, type PlanId } from "../data/content";

export const MAX_QUANTITY = 20;

export type OrderTotal = { kind: "fixed"; amount: number; unit: number } | { kind: "quote" };

export function unitPrice(plan: PlanId): number | null {
  const tier = tiers.find((t) => t.id === plan);
  return tier ? tier.price : null;
}

export function orderTotal(plan: PlanId, quantity: number): OrderTotal {
  const unit = unitPrice(plan);
  if (unit === null) return { kind: "quote" };
  return { kind: "fixed", unit, amount: unit * quantity };
}

export function formatUsd(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

export function planLabel(plan: PlanId): string {
  if (plan === "custom") return "Custom quote";
  return tiers.find((t) => t.id === plan)?.name ?? plan;
}
