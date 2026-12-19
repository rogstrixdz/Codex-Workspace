import { MAX_QUANTITY } from "./pricing.ts";
import type { Plan } from "./types.ts";

export interface ValidOrder {
  plan: Plan;
  quantity: number;
  email: string;
  footageUrl: string | null;
  notes: string | null;
  whatsapp: string | null;
}

export type Parsed = { ok: true; value: ValidOrder } | { ok: false; errors: Record<string, string> };

const PLANS: Plan[] = ["standard", "premium", "ultra", "custom"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** "+251 91 123-4567" -> "+251911234567"; null if it isn't a plausible international number. */
export function normalizePhone(input: string): string | null {
  const cleaned = input.replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Server-side validation. Never trusts client-supplied totals or unknown fields. */
export function parseOrder(raw: unknown): Parsed {
  const errors: Record<string, string> = {};
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  // Honeypot: real visitors never see or fill this field.
  if (str(r.hp_contact).trim() !== "") return { ok: false, errors: { form: "rejected" } };

  const plan = str(r.plan) as Plan;
  if (!PLANS.includes(plan)) errors.plan = "Choose a plan.";

  let quantity = 1;
  if (plan !== "custom") {
    quantity = typeof r.quantity === "number" ? r.quantity : NaN;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      errors.quantity = `Choose between 1 and ${MAX_QUANTITY} shorts.`;
    }
  }

  const email = str(r.email).trim().toLowerCase();
  if (!email) errors.email = "Enter the email we should reply to.";
  else if (email.length > 254 || !EMAIL_RE.test(email)) errors.email = "That email doesn't look right.";

  let footageUrl: string | null = null;
  const urlRaw = str(r.footageUrl).trim();
  if (urlRaw) {
    try {
      const u = new URL(urlRaw);
      if ((u.protocol !== "http:" && u.protocol !== "https:") || urlRaw.length > 2048) throw new Error();
      footageUrl = u.toString();
    } catch {
      errors.footageUrl = "Use a full link starting with https://";
    }
  }

  const notes = str(r.notes).replace(CONTROL_RE, "").trim();
  if (plan === "custom" && notes.length < 20) {
    errors.notes = "Tell us a bit about the project (at least 20 characters).";
  } else if (notes.length > 2000) {
    errors.notes = "Keep notes under 2,000 characters.";
  }

  let whatsapp: string | null = null;
  const waRaw = str(r.whatsapp).trim();
  if (waRaw) {
    whatsapp = normalizePhone(waRaw);
    if (!whatsapp) errors.whatsapp = "Include the country code, e.g. +251911234567.";
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { plan, quantity, email, footageUrl, notes: notes || null, whatsapp } };
}
