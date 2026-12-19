import { customQuote, tiers, type PlanId } from "../data/content";
import { formatUsd } from "../lib/pricing";
import { SectionHead } from "./Work";

export function Pricing({ onSelectPlan }: { onSelectPlan: (p: PlanId) => void }) {
  return (
    <section id="pricing" className="px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-[1180px]">
        <SectionHead eyebrow="Pricing" title="Pick a tier. Pay per short.">
          Simple per-clip pricing for timestamped edits. Each price covers one vertical clip up to 60 seconds.
        </SectionHead>

        <div className="grid gap-5 md:grid-cols-3">
          {tiers.map((t) => (
            <article
              key={t.id}
              data-testid={`price-${t.id}`}
              className={`glass flex flex-col rounded-3xl p-7 ${t.id === "premium" ? "border-accent/40 md:-translate-y-3" : ""}`}
            >
              <h3 className="text-lg font-bold">{t.name}</h3>
              <p className="mt-1 text-sm text-muted">{t.tagline}</p>
              <p className="mt-6 flex items-baseline gap-1.5">
                <span className="tnum text-5xl font-black tracking-tight">{formatUsd(t.price)}</span>
                <span className="text-sm text-muted">per short</span>
              </p>
              <ul className="mt-6 grid flex-1 gap-2.5 text-[0.95rem] text-fg/90">
                {t.features.map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <svg viewBox="0 0 24 24" className="mt-1 h-4 w-4 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12.5 10 17.5 19 7" />
                    </svg>
                    {f}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-xs text-muted">You supply a timestamp or trimmed segment.</p>
              <button
                type="button"
                onClick={() => onSelectPlan(t.id)}
                data-testid={`choose-${t.id}`}
                className={`mt-4 rounded-full px-5 py-3.5 text-base font-semibold transition ${
                  t.id === "premium" ? "bg-lime text-ink hover:brightness-110" : "border border-line bg-fg/5 text-fg hover:bg-fg/10"
                }`}
              >
                Choose {t.name}
              </button>
            </article>
          ))}
        </div>

        <div className="glass mt-5 flex flex-col items-start justify-between gap-4 rounded-3xl p-7 sm:flex-row sm:items-center" data-testid="price-custom">
          <div>
            <h3 className="text-lg font-bold">{customQuote.title}</h3>
            <p className="mt-1 max-w-2xl text-[0.95rem] text-muted">{customQuote.blurb}</p>
          </div>
          <button
            type="button"
            onClick={() => onSelectPlan("custom")}
            data-testid="choose-custom"
            className="shrink-0 rounded-full border border-line bg-fg/5 px-5 py-3.5 text-base font-semibold hover:bg-fg/10"
          >
            Request a quote
          </button>
        </div>
      </div>
    </section>
  );
}
