import { steps, type PlanId } from "../data/content";
import { SectionHead } from "./Work";

export function Process({ onSelectPlan }: { onSelectPlan: (p: PlanId) => void }) {
  return (
    <section id="process" className="px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-[1180px]">
        <SectionHead eyebrow="Process" title="From long episode to short in four steps." />
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="glass rounded-3xl p-6">
              <span className="tnum text-sm font-bold text-accent">0{i + 1}</span>
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-muted">{s.body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="glass rounded-3xl p-7">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">Timestamped edit</p>
            <h3 className="mt-3 text-xl font-bold">You pick the moment.</h3>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-muted">
              Send a timestamp (like 41:20–42:15) or a trimmed segment. We edit exactly that. Fixed price per short: $10, $15 or $25.
            </p>
            <button type="button" onClick={() => onSelectPlan("standard")} className="mt-5 text-sm font-semibold text-accent underline underline-offset-4">
              Order a timestamped edit
            </button>
          </div>
          <div className="glass rounded-3xl p-7">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">Full-episode review</p>
            <h3 className="mt-3 text-xl font-bold">We find the highlights.</h3>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-muted">
              Send the whole episode and we choose the moments worth clipping. This takes more time, so it's quoted per project.
            </p>
            <button type="button" onClick={() => onSelectPlan("custom")} className="mt-5 text-sm font-semibold text-accent underline underline-offset-4">
              Request a custom quote
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
