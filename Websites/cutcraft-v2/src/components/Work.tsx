import { tiers, works, type Work as WorkItem } from "../data/content";
import { formatUsd } from "../lib/pricing";
import { PlatformChips } from "./Brand";

export function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-12 max-w-2xl">
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-accent">{eyebrow}</p>
      <h2 className="display text-[clamp(2.1rem,6vw,4rem)] !leading-[0.95]">{title}</h2>
      {children && <p className="mt-5 text-base leading-relaxed text-muted sm:text-lg">{children}</p>}
    </div>
  );
}

function WorkCard({ work, playing, onPlay, offset }: { work: WorkItem; playing: boolean; onPlay: () => void; offset: boolean }) {
  const tier = tiers.find((t) => t.id === work.tier)!;
  return (
    <article className={`mx-auto flex w-full max-w-[340px] flex-col sm:max-w-none ${offset ? "md:mt-12" : ""}`} data-testid={`work-${work.id}`}>
      <div className="glass relative aspect-[9/16] overflow-hidden rounded-[28px]">
        {playing ? (
          <video
            data-testid={`work-video-${work.id}`}
            src={work.video}
            poster={work.poster}
            controls
            autoPlay
            playsInline
            preload="auto"
            className="h-full w-full bg-black object-cover"
          />
        ) : (
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${work.title}`}
            data-testid={`work-play-${work.id}`}
            className="group absolute inset-0"
          >
            <img
              src={work.poster}
              alt=""
              width={540}
              height={960}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
            <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-lime text-ink shadow-xl transition group-hover:scale-110">
              <svg viewBox="0 0 24 24" className="ml-0.5 h-6 w-6" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </button>
        )}
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/55 px-3 py-1 text-xs font-semibold text-lime backdrop-blur">
          {tier.name} · {formatUsd(tier.price)}
        </span>
      </div>
      <h3 className="mt-5 text-xl font-bold">{work.title}</h3>
      <p className="mt-1.5 text-[0.95rem] leading-relaxed text-muted">{work.blurb}</p>
      <div className="mt-3">
        <PlatformChips ids={work.platforms} />
      </div>
      {work.placeholder && (
        <p className="mt-3 text-xs text-muted/80">Placeholder sample. Final client work goes here.</p>
      )}
    </article>
  );
}

export function Work({ playingId, setPlayingId }: { playingId: string | null; setPlayingId: (id: string | null) => void }) {
  return (
    <section id="work" className="px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-[1180px]">
        <SectionHead eyebrow="Work" title="Three clips. Three levels of polish.">
          Same conversation, three ways to cut it. Press play to see what each tier adds.
        </SectionHead>
        <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-3 md:gap-8">
          {works.map((w, i) => (
            <WorkCard
              key={w.id}
              work={w}
              playing={playingId === w.id}
              onPlay={() => setPlayingId(w.id)}
              offset={i === 1}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
