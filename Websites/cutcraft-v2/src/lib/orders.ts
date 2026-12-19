import type { PlanId } from "../data/content";
import { MAX_QUANTITY } from "./pricing";

export interface OrderPayload {
  plan: PlanId;
  quantity: number;
  email: string;
  footageUrl: string; // optional, "" when empty
  notes: string;
  whatsapp: string; // optional, "" when empty; international format like +251911234567
  hp_contact: string; // honeypot: hidden from people, always "" for them. Bots fill it and get rejected.
}

/** The server rejected specific fields (HTTP 400 "validation"). Not worth retrying. */
export class OrderValidationError extends Error {
  fields: OrderErrors;
  constructor(fields: OrderErrors) {
    super("validation");
    this.fields = fields;
  }
}

export interface OrderResult {
  reference: string;
  demo: boolean; // true when produced by mock mode (nothing stored)
}

export type OrderErrors = Partial<Record<Exclude<keyof OrderPayload, "hp_contact">, string>>;

/** "+251 91 123-4567" -> "+251911234567", or null if it isn't a plausible international number. Mirrors the server. */
export function normalizePhone(input: string): string | null {
  const cleaned = input.replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateOrder(v: OrderPayload): OrderErrors {
  const e: OrderErrors = {};
  const email = v.email.trim();
  if (!email) e.email = "Enter the email we should reply to.";
  else if (!EMAIL_RE.test(email)) e.email = "That email doesn't look right.";

  const url = v.footageUrl.trim();
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
    } catch {
      e.footageUrl = "Use a full link starting with https://";
    }
  }

  const wa = v.whatsapp.trim();
  if (wa && !normalizePhone(wa)) e.whatsapp = "Include the country code, e.g. +251911234567.";

  const notes = v.notes.trim();
  if (v.plan === "custom" && notes.length < 20) {
    e.notes = "Tell us a bit about the project (at least 20 characters).";
  } else if (notes.length > 2000) {
    e.notes = "Keep notes under 2,000 characters.";
  }

  if (v.plan !== "custom") {
    if (!Number.isInteger(v.quantity) || v.quantity < 1 || v.quantity > MAX_QUANTITY) {
      e.quantity = `Choose between 1 and ${MAX_QUANTITY} shorts.`;
    }
  }
  return e;
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const MODE = import.meta.env.VITE_ORDERS_MODE === "mock" ? "mock" : "live";

let mockAttempts = 0;

async function mockSubmit(): Promise<OrderResult> {
  await new Promise((r) => setTimeout(r, 700));
  // `?orderFail=1` makes the first attempt fail so the retry UI can be previewed.
  const forceFail = new URLSearchParams(location.search).get("orderFail") === "1";
  mockAttempts += 1;
  if (forceFail && mockAttempts === 1) throw new Error("Simulated network failure");
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let ref = "CC-";
  for (let i = 0; i < 6; i++) ref += alphabet[Math.floor(Math.random() * alphabet.length)];
  return { reference: ref, demo: true };
}

/**
 * POST /api/orders. Implemented by worker/index.ts:
 *   request  JSON body = OrderPayload, header `Idempotency-Key`
 *   success  200/201 { "reference": "CC-XXXXXX" } — only after the order is stored
 *   400      { error: "validation", fields } shows inline errors; any other non-2xx keeps entries and offers retry.
 * The server re-validates everything and computes the price; the total shown here is display-only.
 */
export async function submitOrder(
  payload: OrderPayload,
  idempotencyKey: string,
): Promise<OrderResult> {
  if (MODE === "mock") return mockSubmit();
  const res = await fetch("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(payload),
  });
  if (res.status === 400) {
    const err = (await res.json().catch(() => null)) as { error?: string; fields?: OrderErrors } | null;
    // Bad input is not a network problem: show it next to the fields instead of offering "try again".
    if (err?.error === "validation" && err.fields && !("form" in err.fields)) throw new OrderValidationError(err.fields);
  }
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const data = (await res.json().catch(() => null)) as { reference?: string } | null;
  if (!data?.reference) throw new Error("No reference returned");
  return { reference: data.reference, demo: false };
}
