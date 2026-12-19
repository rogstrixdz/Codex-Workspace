import { useEffect, useRef, useState } from "react";
import { SAMPLE_COUNTER_TARGET } from "../data/content";
import { useInView, useReducedMotion } from "../lib/hooks";

/**
 * Digits-only sample counter. It counts up whenever it scrolls into view and
 * resets when it leaves, so it replays on return. Every digit sits in a fixed-width
 * cell and the digit count never changes, so neighbouring text never shifts.
 */
export function DigitCounter({ target = SAMPLE_COUNTER_TARGET, duration = 2400 }: { target?: number; duration?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, 0.5);
  const reduced = useReducedMotion();
  const [value, setValue] = useState(reduced ? target : 0);

  useEffect(() => {
    if (reduced) {
      setValue(target);
      return;
    }
    if (!inView) {
      setValue(0);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const eased = k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
      setValue(Math.round(target * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, reduced, target, duration]);

  const len = String(target).length;
  const digits = String(value).padStart(len, "0").split("");
  const firstSig = digits.findIndex((d) => d !== "0");

  return (
    <div ref={ref} className="shrink-0" aria-hidden="true">
      <div className="tnum flex text-[clamp(2.1rem,4.4vw,3.6rem)] font-extrabold leading-none tracking-tight">
        {digits.map((d, i) => {
          const fromRight = len - i;
          const gap = i > 0 && fromRight % 3 === 0;
          const dim = firstSig === -1 || i < firstSig;
          return (
            <span
              key={i}
              className={`inline-block w-[0.62em] text-center ${dim ? "text-fg/20" : "text-fg"} ${gap ? "ml-[0.28em]" : ""}`}
            >
              {d}
            </span>
          );
        })}
      </div>
      <p className="mt-2 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted">
        Sample metric
      </p>
    </div>
  );
}
