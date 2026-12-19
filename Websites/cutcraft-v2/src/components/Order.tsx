import { useEffect, useRef, useState } from "react";
import { tiers, type PlanId } from "../data/content";
import {
  OrderValidationError,
  newIdempotencyKey,
  submitOrder,
  validateOrder,
  type OrderErrors,
  type OrderPayload,
  type OrderResult,
} from "../lib/orders";
import { MAX_QUANTITY, formatUsd, orderTotal, planLabel } from "../lib/pricing";
import { SectionHead } from "./Work";

type Status = "idle" | "sending" | "error" | "success";

const plans: { id: PlanId; name: string; sub: string }[] = [
  ...tiers.map((t) => ({ id: t.id as PlanId, name: t.name, sub: `${formatUsd(t.price)} per short` })),
  { id: "custom", name: "Custom quote", sub: "Price agreed first" },
];

const fieldCls =
  "w-full rounded-2xl border border-line bg-fg/[0.04] px-4 py-3.5 text-base text-fg placeholder:text-muted/60 focus:border-accent/70 focus:outline-none aria-[invalid=true]:border-danger/70";

export function Order({
  plan,
  onPlanChange,
  focusTick,
}: {
  plan: PlanId;
  onPlanChange: (p: PlanId) => void;
  focusTick: number;
}) {
  const [quantity, setQuantity] = useState(1);
  const [email, setEmail] = useState("");
  const [footageUrl, setFootageUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState<OrderErrors>({});
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<OrderResult | null>(null);
  const [submitted, setSubmitted] = useState<OrderPayload | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const waRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const keyRef = useRef(newIdempotencyKey());
  const lastHash = useRef("");

  const total = orderTotal(plan, quantity);
  const isCustom = plan === "custom";

  // When a pricing card preselects a plan, move focus to the next useful field.
  useEffect(() => {
    if (focusTick === 0) return;
    const t = window.setTimeout(() => {
      (plan === "custom" ? notesRef.current : emailRef.current)?.focus({ preventScroll: true });
    }, 450);
    return () => window.clearTimeout(t);
  }, [focusTick, plan]);

  const payload = (): OrderPayload => ({
    plan,
    quantity: isCustom ? 1 : quantity,
    email: email.trim(),
    footageUrl: footageUrl.trim(),
    notes: notes.trim(),
    whatsapp: whatsapp.trim(),
    hp_contact: trap,
  });

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (status === "sending") return;
    const p = payload();
    const errs = validateOrder(p);
    setErrors(errs);
    if (Object.keys(errs).length) {
      const order: [keyof OrderPayload, HTMLElement | null][] = [
        ["email", emailRef.current],
        ["whatsapp", waRef.current],
        ["footageUrl", urlRef.current],
        ["notes", notesRef.current],
      ];
      order.find(([k]) => errs[k])?.[1]?.focus();
      return;
    }
    // Same payload on retry => same idempotency key, so a retry can't create a duplicate.
    const hash = JSON.stringify(p);
    if (hash !== lastHash.current) {
      keyRef.current = newIdempotencyKey();
      lastHash.current = hash;
    }
    setStatus("sending");
    try {
      const r = await submitOrder(p, keyRef.current);
      setResult(r);
      setSubmitted(p);
      setStatus("success");
    } catch (err) {
      if (err instanceof OrderValidationError) {
        setErrors(err.fields);
        setStatus("idle");
        const first = (["email", "whatsapp", "footageUrl", "notes"] as const).find((k) => err.fields[k]);
        ({ email: emailRef, whatsapp: waRef, footageUrl: urlRef, notes: notesRef })[first ?? "email"].current?.focus();
        return;
      }
      setStatus("error"); // entries are kept in state, so the visitor can retry
    }
  };

  const reset = () => {
    setQuantity(1);
    setEmail("");
    setFootageUrl("");
    setNotes("");
    setWhatsapp("");
    setTrap("");
    setErrors({});
    setResult(null);
    setSubmitted(null);
    lastHash.current = "";
    keyRef.current = newIdempotencyKey();
    setStatus("idle");
  };

  const totalText = total.kind === "quote" ? "Custom quote" : formatUsd(total.amount);

  return (
    <section id="order" className="px-5 pb-28 pt-24 sm:px-8">
      <div className="mx-auto max-w-[760px]">
        <SectionHead eyebrow="Order" title="Get your first short.">
          Choose a tier, tell us where the footage is, and we'll take it from there. This sends an order request. Payment isn't collected on this page.
        </SectionHead>

        {status === "success" && result && submitted ? (
          <div className="glass rounded-3xl p-8 text-center" role="status" data-testid="order-success">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-lime text-ink">
              <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12.5 10 17.5 19 7" />
              </svg>
            </div>
            <h3 className="mt-5 text-2xl font-bold">Request received</h3>
            <p className="mt-2 text-muted">
              Your reference number is
            </p>
            <p className="tnum mt-2 font-mono text-3xl font-bold tracking-wider text-accent" data-testid="order-reference">
              {result.reference}
            </p>
            <p className="mt-4 text-sm text-muted">
              {planLabel(submitted.plan)}
              {submitted.plan !== "custom" && ` × ${submitted.quantity}`} ·{" "}
              {orderTotal(submitted.plan, submitted.quantity).kind === "quote"
                ? "Custom quote"
                : formatUsd((orderTotal(submitted.plan, submitted.quantity) as { amount: number }).amount)}
              {" · "}We'll reply to {submitted.email}.
            </p>
            {result.demo && (
              <p className="mt-4 rounded-xl border border-line bg-fg/5 px-4 py-2 text-xs text-muted">
                Demo mode: nothing was stored. This reference is not real.
              </p>
            )}
            <button type="button" onClick={reset} className="mt-6 text-sm font-semibold text-accent underline underline-offset-4">
              Place another request
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="glass grid gap-7 rounded-3xl p-6 sm:p-8" data-testid="order-form">
            <fieldset>
              <legend className="mb-3 text-sm font-semibold">Plan</legend>
              <div role="radiogroup" className="grid gap-2.5 sm:grid-cols-4">
                {plans.map((p) => (
                  <label key={p.id} className="relative cursor-pointer">
                    <input
                      type="radio"
                      name="plan"
                      value={p.id}
                      checked={plan === p.id}
                      onChange={() => onPlanChange(p.id)}
                      className="peer sr-only-ish"
                      data-testid={`plan-${p.id}`}
                    />
                    <span className="block rounded-2xl border border-line bg-fg/[0.04] px-4 py-3 transition peer-checked:border-accent peer-checked:bg-accent/10 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                      <span className="block text-sm font-bold">{p.name}</span>
                      <span className="block text-xs text-muted">{p.sub}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {!isCustom && (
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p id="qty-label" className="text-sm font-semibold">
                    Number of shorts
                  </p>
                  <p className="text-xs text-muted">Up to {MAX_QUANTITY} per request.</p>
                </div>
                <div className="flex items-center gap-1 rounded-full border border-line bg-fg/[0.04] p-1" role="group" aria-labelledby="qty-label">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    data-testid="qty-dec"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="grid h-10 w-10 place-items-center rounded-full text-xl hover:bg-fg/10 disabled:opacity-30"
                  >
                    −
                  </button>
                  <output aria-live="polite" data-testid="qty-value" className="tnum w-10 text-center text-lg font-bold">
                    {quantity}
                  </output>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    data-testid="qty-inc"
                    disabled={quantity >= MAX_QUANTITY}
                    onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
                    className="grid h-10 w-10 place-items-center rounded-full text-xl hover:bg-fg/10 disabled:opacity-30"
                  >
                    +
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-2xl border border-line bg-fg/[0.05] px-5 py-4">
              <div>
                <p className="text-xs uppercase tracking-[0.14em] text-muted">Total</p>
                {total.kind === "fixed" && (
                  <p className="text-xs text-muted">
                    {quantity} × {formatUsd(total.unit)} · {planLabel(plan)}
                  </p>
                )}
                {total.kind === "quote" && <p className="text-xs text-muted">We'll agree a price with you first.</p>}
              </div>
              <output aria-live="polite" data-testid="order-total" className="tnum text-3xl font-black text-accent">
                {totalText}
              </output>
            </div>

            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-semibold">
                Email
              </label>
              <input
                ref={emailRef}
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@podcast.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "email-err" : undefined}
                className={fieldCls}
              />
              {errors.email && (
                <p id="email-err" className="mt-1.5 text-sm text-danger">
                  {errors.email}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="whatsapp" className="mb-2 block text-sm font-semibold">
                WhatsApp <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                ref={waRef}
                id="whatsapp"
                name="whatsapp"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                placeholder="+251 91 123 4567"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                aria-invalid={!!errors.whatsapp}
                aria-describedby={errors.whatsapp ? "whatsapp-err" : "whatsapp-hint"}
                className={fieldCls}
                data-testid="whatsapp"
              />
              {errors.whatsapp ? (
                <p id="whatsapp-err" className="mt-1.5 text-sm text-danger">
                  {errors.whatsapp}
                </p>
              ) : (
                <p id="whatsapp-hint" className="mt-1.5 text-xs text-muted">
                  Add your number with country code and we'll also update you on WhatsApp.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="footage" className="mb-2 block text-sm font-semibold">
                Footage link <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                ref={urlRef}
                id="footage"
                name="footage"
                type="url"
                inputMode="url"
                placeholder="https://drive.google.com/…"
                value={footageUrl}
                onChange={(e) => setFootageUrl(e.target.value)}
                aria-invalid={!!errors.footageUrl}
                aria-describedby={errors.footageUrl ? "footage-err" : undefined}
                className={fieldCls}
              />
              {errors.footageUrl && (
                <p id="footage-err" className="mt-1.5 text-sm text-danger">
                  {errors.footageUrl}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="notes" className="mb-2 block text-sm font-semibold">
                {isCustom ? "Your brief" : "Editing notes"}{" "}
                {!isCustom && <span className="font-normal text-muted">(optional)</span>}
              </label>
              <textarea
                ref={notesRef}
                id="notes"
                name="notes"
                rows={4}
                placeholder={
                  isCustom
                    ? "What are you making? Episode length, how many clips, any motion graphics or B-roll."
                    : "Timestamp (e.g. 41:20–42:15), caption style, anything we should know."
                }
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                aria-invalid={!!errors.notes}
                aria-describedby={errors.notes ? "notes-err" : undefined}
                className={fieldCls}
              />
              {errors.notes && (
                <p id="notes-err" className="mt-1.5 text-sm text-danger">
                  {errors.notes}
                </p>
              )}
            </div>

            {/* Honeypot: invisible to people and skipped by keyboard and screen readers. Bots fill it in and get rejected. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
              <label>
                Leave this empty
                <input type="text" name="hp_contact" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} data-testid="hp" />
              </label>
            </div>

            {status === "error" && (
              <div role="alert" data-testid="order-error" className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
                We couldn't save your request. Your details are still here.
                <button type="button" onClick={() => submit()} data-testid="order-retry" className="ml-2 font-semibold underline underline-offset-4">
                  Try again
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={status === "sending"}
              data-testid="order-submit"
              className="rounded-full bg-lime px-6 py-4 text-base font-bold text-ink transition hover:brightness-110 disabled:opacity-60"
            >
              {status === "sending" ? "Sending…" : isCustom ? "Request a quote" : `Send order request · ${totalText}`}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
