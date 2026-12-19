import { useRef, useState } from "react";
import { layerLabels, tiers, type LayerId, type PlanId, type TierId } from "../data/content";
import { formatUsd } from "../lib/pricing";
import { SectionHead } from "./Work";

const CAPTION_WORDS = ["The", "best", "clip", "starts", "with", "a", "hook."];
const TRACKS: LayerId[] = ["cuts", "captions", "zoom", "sound", "motion", "broll"];

function Check() {
  return (
    <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5 10 17.5 19 7" />
    </svg>
  );
}

/** A CSS-only phone mock that layers on what each tier adds. */
function PhoneDemo({ tier }: { tier: TierId }) {
  const premium = tier !== "standard";
  const ultra = tier === "ultra";
  return (
    <div
      className="relative mx-auto aspect-[9/16] text-paper w-[min(70vw,250px)] overflow-hidden rounded-[30px] border border-white/15 bg-ink-2 shadow-[0_30px_80px_-30px_rgba(200,255,62,0.3)]"
      data-testid="phone-demo"
      data-tier={tier}
    >
      <div
        key={`bg-${tier}`}
        className={`demo-anim absolute -inset-[10%] ${premium ? "[animation:zoom-punch_6s_ease-in-out_infinite]" : ""}`}
        style={{ background: "radial-gradient(120% 80% at 50% 30%, #1d1d22, #0a0a0b)" }}
      >
        <div className="absolute -left-10 top-10 h-40 w-40 rounded-full bg-lime/25 blur-3xl" />
        <div className="absolute -right-10 top-2/3 h-40 w-40 rounded-full bg-violet-500/25 blur-3xl" />
        <div className="absolute inset-x-8 top-[36%] flex h-20 items-center justify-between">
          {Array.from({ length: 18 }).map((_, i) => (
            <span
              key={i}
              className={`w-1 rounded-full ${i % 5 === 0 ? "bg-lime" : "bg-paper/80"}`}
              style={{ height: `${22 + ((i * 37) % 56)}%` }}
            />
          ))}
        </div>
      </div>

      {/* B-roll tile (Ultra) */}
      {ultra && (
        <div className="demo-anim absolute right-3 top-6 grid h-16 w-16 place-items-center rounded-2xl border border-white/30 bg-gradient-to-br from-orange-400 to-violet-500 [animation:pop-in_6s_ease-in-out_infinite]">
          <svg viewBox="0 0 24 24" className="h-6 w-6 text-white" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </div>
      )}
      {/* Motion graphic bars + lower third (Ultra) */}
      {ultra && (
        <>
          <div className="absolute left-3 top-8 grid w-24 gap-1.5" aria-hidden="true">
            {[1, 0.7, 0.85].map((w, i) => (
              <span
                key={i}
                className="demo-anim h-2 origin-left rounded-full bg-lime [animation:fill-bar_3s_ease-out_infinite]"
                style={{ width: `${w * 100}%`, animationDelay: `${i * 0.25}s` }}
              />
            ))}
          </div>
          <div className="demo-anim absolute left-0 top-[56%] rounded-r-xl bg-lime px-3 py-1.5 text-ink [animation:slide-in-left_6s_ease-in-out_infinite]">
            <span className="block text-[0.5rem] font-semibold uppercase tracking-widest opacity-70">Guest</span>
            <span className="text-xs font-extrabold">Name · Role</span>
          </div>
        </>
      )}

      {/* Captions */}
      <p
        key={`cap-${tier}`}
        className={`absolute inset-x-3 bottom-[12%] text-center font-extrabold leading-tight ${
          premium ? "text-[1.15rem] uppercase" : "text-[1.02rem]"
        }`}
        data-testid="demo-caption"
      >
        {CAPTION_WORDS.map((w, i) => (
          <span key={i}>
          <span
            className={`demo-anim mx-0.5 inline-block ${
              premium ? "opacity-40 [animation:word-on_5.6s_ease-in-out_infinite]" : ""
            } ${ultra ? "rounded-md px-1" : ""}`}
            style={
              premium
                ? {
                    animationDelay: `${i * 0.7}s`,
                    ...(ultra ? { backgroundColor: "rgba(200,255,62,0.0)" } : {}),
                  }
                : undefined
            }
          >
            {w}
          </span>{" "}
          </span>
        ))}
      </p>
      <span className="absolute left-3 top-3 rounded-full bg-black/50 px-2 py-0.5 text-[0.55rem] font-semibold uppercase tracking-wider text-paper/80">
        Demo · {tier}
      </span>
    </div>
  );
}

function Timeline({ tier }: { tier: TierId }) {
  const layers = tiers.find((t) => t.id === tier)!.layers;
  return (
    <div className="glass mx-auto mt-6 w-full max-w-md rounded-2xl p-4" aria-label="Editing layers included">
      <div className="relative">
        <ul className="grid gap-1.5">
          {TRACKS.map((l) => {
            const on = layers.includes(l);
            return (
              <li key={l} className="flex items-center gap-3 text-xs" data-on={on}>
                <span className={`w-28 shrink-0 ${on ? "text-fg" : "text-muted/60"}`}>{layerLabels[l]}</span>
                <span className={`h-2 flex-1 rounded-full ${on ? "bg-accent/80" : "border border-dashed border-line"}`} />
              </li>
            );
          })}
        </ul>
        <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-[7.75rem] right-0 top-0">
          <span className="demo-anim absolute -bottom-1 -top-1 w-0.5 rounded bg-paper/80 [animation:playhead_6s_linear_infinite]" />
        </span>
      </div>
    </div>
  );
}

export function Services({ onSelectPlan }: { onSelectPlan: (p: PlanId) => void }) {
  const [tier, setTier] = useState<TierId>("premium");
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = tiers.find((t) => t.id === tier)!;

  const onKey = (e: React.KeyboardEvent, i: number) => {
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % tiers.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + tiers.length) % tiers.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = tiers.length - 1;
    if (n < 0) return;
    e.preventDefault();
    setTier(tiers[n].id);
    tabs.current[n]?.focus();
  };

  return (
    <section id="services" className="px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-[1180px]">
        <SectionHead eyebrow="Services" title="See what each tier adds.">
          Every tier turns one moment from your episode into a captioned 9:16 short. Higher tiers add more edit on top. Switch tiers to preview the layers.
        </SectionHead>

        <div className="grid items-start gap-12 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <div>
            <div role="tablist" aria-label="Editing tier" className="glass inline-flex rounded-full p-1">
              {tiers.map((t, i) => (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tier === t.id}
                  aria-controls="tier-panel"
                  tabIndex={tier === t.id ? 0 : -1}
                  onClick={() => setTier(t.id)}
                  onKeyDown={(e) => onKey(e, i)}
                  className={`rounded-full px-4 py-2.5 text-sm font-semibold transition sm:px-5 ${
                    tier === t.id ? "bg-lime text-ink" : "text-fg/80 hover:text-fg"
                  }`}
                >
                  {t.name} <span className="opacity-70">{formatUsd(t.price)}</span>
                </button>
              ))}
            </div>

            <div id="tier-panel" role="tabpanel" aria-labelledby={`tab-${tier}`} className="mt-8">
              <h3 className="text-2xl font-bold sm:text-3xl">{current.tagline}</h3>
              <ul className="mt-5 grid gap-3">
                {current.features.map((f) => (
                  <li key={f} className="flex gap-3 text-base text-fg/90">
                    <Check />
                    {f}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => onSelectPlan(tier)}
                className="mt-8 inline-flex rounded-full bg-lime px-6 py-3.5 text-base font-semibold text-ink transition hover:brightness-110"
              >
                Order {current.name} · {formatUsd(current.price)}
              </button>
              <p className="mt-4 max-w-md text-sm text-muted">
                You choose the moment with a timestamp or a trimmed segment. Need us to find highlights in a full episode? That's a{" "}
                <button type="button" onClick={() => onSelectPlan("custom")} className="text-accent underline underline-offset-4">
                  custom quote
                </button>
                .
              </p>
            </div>
          </div>

          <div>
            <PhoneDemo tier={tier} />
            <Timeline tier={tier} />
          </div>
        </div>
      </div>
    </section>
  );
}
