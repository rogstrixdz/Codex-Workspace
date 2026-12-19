import { useRef } from "react";
import { HERO_CLIP_ID, works } from "../data/content";
import { useReducedMotion } from "../lib/hooks";
import { PlatformRow } from "./Brand";
import { DigitCounter } from "./Counter";
import { ViewsChart } from "./ViewsChart";

export function Hero({ onOrder, onPlayHero }: { onOrder: () => void; onPlayHero: () => void }) {
  const reduced = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const clip = works.find((w) => w.id === HERO_CLIP_ID) ?? works[0];

  // Slight tilt toward the cursor on top of the base rotation (desktop pointers only).
  const onMove = (e: React.PointerEvent) => {
    if (reduced || e.pointerType !== "mouse" || !card.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    card.current.style.setProperty("--rx", `${(-ny * 5).toFixed(2)}deg`);
    card.current.style.setProperty("--ry", `${(nx * 7).toFixed(2)}deg`);
  };
  const onLeave = () => {
    card.current?.style.setProperty("--rx", "0deg");
    card.current?.style.setProperty("--ry", "0deg");
  };

  return (
    <section id="top" className="relative px-5 pb-20 pt-28 sm:px-8 sm:pt-32 lg:pt-36" onPointerMove={onMove} onPointerLeave={onLeave}>
      <div className="mx-auto grid max-w-[1320px] items-center gap-14 lg:grid-cols-[1.28fr_0.72fr] lg:gap-8">
        {/* Left: headline, counter, copy, CTAs */}
        <div>
          <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-fg/[0.04] px-3 py-1.5 text-xs font-medium text-fg/80">
            <span className="h-1.5 w-1.5 rounded-full bg-lime" />
            Short-form editing for podcasts
          </p>

          <h1 className="display">
            <span className="block whitespace-nowrap text-[clamp(2.7rem,12.4vw,7.4rem)]">Stop the</span>
            <span className="mt-[0.1em] flex flex-wrap items-end gap-x-8 gap-y-4">
              <span className="whitespace-nowrap font-serif text-[clamp(3.4rem,16vw,10.4rem)] font-normal normal-case italic leading-[0.8] tracking-[-0.03em] text-accent">
                scroll.
              </span>
              <DigitCounter />
            </span>
          </h1>

          <p className="mt-8 max-w-xl text-xl font-medium text-fg sm:text-2xl">
            Make every second worth watching.
          </p>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-muted">
            We turn long podcast conversations into captioned vertical shorts for YouTube Shorts, TikTok and Instagram Reels. From $10 a clip.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <a
              href="#order"
              onClick={(e) => {
                e.preventDefault();
                onOrder();
              }}
              className="inline-flex items-center gap-2 rounded-full bg-lime px-6 py-3.5 text-base font-semibold text-ink transition hover:brightness-110"
            >
              Get your first short
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </a>
            <a
              href="#work"
              className="glass inline-flex items-center rounded-full px-6 py-3.5 text-base font-semibold text-fg transition hover:bg-fg/10"
            >
              View our work
            </a>
          </div>

          <div className="mt-9">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted">Made for</p>
            <PlatformRow />
          </div>
        </div>

        {/* Right: one tilted 9:16 card with the overlapping chart */}
        <div className="relative mx-auto w-[min(62vw,250px)] sm:w-[280px] lg:w-[min(24vw,340px)]">
          <div
            aria-hidden="true"
            className="absolute -inset-10 -z-10 rounded-full bg-lime/15 blur-3xl"
          />
          <div
            ref={card}
            className="relative aspect-[9/16] transition-transform duration-200 ease-out will-change-transform"
            style={{ transform: "perspective(1200px) rotate(5deg) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))" }}
          >
            <button
              type="button"
              onClick={onPlayHero}
              aria-label={`Play example video: ${clip.title}`}
              data-testid="hero-play"
              className="group absolute inset-0 overflow-hidden rounded-[28px] shadow-[0_40px_90px_-30px_rgba(200,255,62,0.35)] ring-1 ring-white/15"
            >
              <img
                src={clip.poster}
                alt=""
                width={540}
                height={960}
                fetchPriority="high"
                decoding="async"
                className="h-full w-full object-cover object-[50%_35%]"
              />
              <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
              <span className="absolute left-1/2 top-[44%] grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-lime text-ink shadow-xl transition group-hover:scale-110">
                <svg viewBox="0 0 24 24" className="ml-0.5 h-6 w-6" fill="currentColor" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
            </button>
          </div>

          <div className="absolute -bottom-6 -left-[16%] z-10 w-[122%] max-w-[370px] sm:-bottom-4 lg:-left-[30%] lg:-bottom-[15%]">
            <ViewsChart />
          </div>
        </div>
      </div>
      <p className="sr-only-ish">
        Illustrative sample counter counting up to 3.6 million views. These are sample metrics, not client results.
      </p>
    </section>
  );
}
