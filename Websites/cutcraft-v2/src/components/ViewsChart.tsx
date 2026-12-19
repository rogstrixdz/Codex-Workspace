import { useEffect, useRef } from "react";
import { SAMPLE_VIEWS } from "../data/content";
import { clamp, formatCompact } from "../lib/format";
import { useReducedMotion } from "../lib/hooks";

const W = 320;
const H = 132;
const PAD = { l: 34, r: 10, t: 12, b: 16 };
const INNER_W = W - PAD.l - PAD.r;
const INNER_H = H - PAD.t - PAD.b;
const Y_MAX = 260_000;
const N = SAMPLE_VIEWS.length;
const LAST = N - 1;
const GROWTH = 0.95; // how much scrolling steepens the end of the curve

const xAt = (i: number) => PAD.l + (i * INNER_W) / LAST;
const yAt = (v: number) => PAD.t + (1 - v / Y_MAX) * INNER_H;
const valueAtY = (y: number) => Y_MAX * (1 - (y - PAD.t) / INNER_H);

/** Scrolling (p: 0..1) steepens the recent end of the curve. p = 0 ends at 124K. */
function seriesFor(p: number): number[] {
  return SAMPLE_VIEWS.map((v, i) => v * (1 + GROWTH * p * Math.pow(i / LAST, 2.2)));
}

// Monotone cubic (Fritsch–Carlson): the highlighted dot sits exactly on the path.
function slopes(ys: number[]): number[] {
  const dx = INNER_W / LAST;
  const d: number[] = [];
  for (let i = 0; i < N - 1; i++) d.push((ys[i + 1] - ys[i]) / dx);
  const m: number[] = [d[0]];
  for (let i = 1; i < N - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[N - 2]);
  for (let i = 0; i < N - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return m;
}

function buildPath(ys: number[], m: number[]): string {
  const dx = INNER_W / LAST;
  let d = `M${xAt(0).toFixed(2)} ${ys[0].toFixed(2)}`;
  for (let i = 0; i < N - 1; i++) {
    const x0 = xAt(i);
    const x1 = xAt(i + 1);
    d += `C${(x0 + dx / 3).toFixed(2)} ${(ys[i] + (m[i] * dx) / 3).toFixed(2)} ${(x1 - dx / 3).toFixed(2)} ${(ys[i + 1] - (m[i + 1] * dx) / 3).toFixed(2)} ${x1.toFixed(2)} ${ys[i + 1].toFixed(2)}`;
  }
  return d;
}

function yOnCurve(f: number, ys: number[], m: number[]): number {
  const dx = INNER_W / LAST;
  const i = clamp(Math.floor(f), 0, N - 2);
  const t = f - i;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * ys[i] +
    (t3 - 2 * t2 + t) * dx * m[i] +
    (-2 * t3 + 3 * t2) * ys[i + 1] +
    (t3 - t2) * dx * m[i + 1]
  );
}

export function ViewsChart() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const root = useRef<HTMLDivElement>(null);
  const svgBox = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const area = useRef<SVGPathElement>(null);
  const guide = useRef<SVGLineElement>(null);
  const dotG = useRef<SVGGElement>(null);
  const bubble = useRef<SVGGElement>(null);
  const bubbleText = useRef<SVGTextElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const dayOut = useRef<HTMLSpanElement>(null);

  // Animation state lives in refs so pointer/scroll updates don't re-render React.
  const s = useRef({ idx: LAST, tIdx: LAST, p: 0, tP: 0, raf: 0, reset: 0, lastRound: -1 });

  const render = () => {
    const st = s.current;
    const vals = seriesFor(st.p);
    const ys = vals.map(yAt);
    const m = slopes(ys);
    const d = buildPath(ys, m);
    line.current?.setAttribute("d", d);
    area.current?.setAttribute(
      "d",
      `${d}L${xAt(LAST).toFixed(2)} ${(H - PAD.b).toFixed(2)}L${xAt(0).toFixed(2)} ${(H - PAD.b).toFixed(2)}Z`,
    );

    const f = clamp(st.idx, 0, LAST);
    const x = PAD.l + (f * INNER_W) / LAST;
    const y = yOnCurve(f, ys, m);
    const value = valueAtY(y);
    guide.current?.setAttribute("x1", x.toFixed(2));
    guide.current?.setAttribute("x2", x.toFixed(2));
    guide.current?.setAttribute("y1", y.toFixed(2));
    dotG.current?.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);

    const day = Math.round(f) + 1;
    // Keep the bubble inside the chart horizontally.
    const bx = clamp(x, PAD.l + 20, W - PAD.r - 20);
    bubble.current?.setAttribute("transform", `translate(${bx.toFixed(2)} ${Math.max(PAD.t + 6, y - 18).toFixed(2)})`);
    if (bubbleText.current) bubbleText.current.textContent = `Day ${day}`;
    if (readout.current) readout.current.textContent = formatCompact(value);
    if (dayOut.current) dayOut.current.textContent = `Day ${day} of ${N}`;

    const r = Math.round(f);
    if (r !== st.lastRound) {
      st.lastRound = r;
      const el = root.current;
      el?.setAttribute("aria-valuenow", String(r));
      el?.setAttribute(
        "aria-valuetext",
        `Day ${r + 1}: ${formatCompact(valueAtY(yOnCurve(r, ys, m)))} views, sample data`,
      );
    }
  };

  const frame = () => {
    const st = s.current;
    st.raf = 0;
    if (reducedRef.current) {
      st.idx = st.tIdx;
      st.p = st.tP;
    } else {
      st.idx += (st.tIdx - st.idx) * 0.22;
      st.p += (st.tP - st.p) * 0.14;
      if (Math.abs(st.tIdx - st.idx) < 0.003) st.idx = st.tIdx;
      if (Math.abs(st.tP - st.p) < 0.002) st.p = st.tP;
    }
    render();
    if (st.idx !== st.tIdx || st.p !== st.tP) st.raf = requestAnimationFrame(frame);
  };
  const schedule = () => {
    if (!s.current.raf) s.current.raf = requestAnimationFrame(frame);
  };

  const setTarget = (idx: number) => {
    s.current.tIdx = clamp(idx, 0, LAST);
    schedule();
  };
  const idxFromClientX = (clientX: number) => {
    const rect = svgBox.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return LAST;
    const vx = ((clientX - rect.left) / rect.width) * W;
    return clamp(((vx - PAD.l) / INNER_W) * LAST, 0, LAST);
  };
  const resetSoon = (delay: number) => {
    window.clearTimeout(s.current.reset);
    s.current.reset = window.setTimeout(() => setTarget(LAST), delay);
  };

  useEffect(() => {
    const st = s.current;
    // Progress starts at 0 when the chart first sits fully in view (so it reads 124K on
    // arrival, on phones too) and reaches 1 after three quarters of a screen of scrolling.
    const onScroll = () => {
      const rect = root.current?.getBoundingClientRect();
      const docBottom = rect ? rect.bottom + window.scrollY : 0;
      const start = Math.max(0, docBottom + 16 - window.innerHeight);
      st.tP = clamp((window.scrollY - start) / (window.innerHeight * 0.75), 0, 1);
      schedule();
    };
    onScroll();
    st.p = st.tP;
    render();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(st.raf);
      window.clearTimeout(st.reset);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const cur = Math.round(s.current.tIdx);
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - 1;
    else if (e.key === "PageUp") next = cur + 5;
    else if (e.key === "PageDown") next = cur - 5;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = LAST;
    if (next === null) return;
    e.preventDefault();
    window.clearTimeout(s.current.reset);
    setTarget(next);
  };

  const gridVals = [0, 100_000, 200_000];

  return (
    <div
      ref={root}
      role="slider"
      tabIndex={0}
      aria-label="Views over time, sample data. Use arrow keys to inspect each day."
      aria-valuemin={0}
      aria-valuemax={LAST}
      aria-valuenow={LAST}
      aria-valuetext="Day 24: 124K views, sample data"
      onKeyDown={onKeyDown}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse") {
          window.clearTimeout(s.current.reset);
          setTarget(idxFromClientX(e.clientX));
        } else if (e.buttons > 0 || e.pressure > 0) {
          setTarget(idxFromClientX(e.clientX));
        }
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== "mouse") {
          window.clearTimeout(s.current.reset);
          setTarget(idxFromClientX(e.clientX));
        }
      }}
      onPointerUp={(e) => e.pointerType !== "mouse" && resetSoon(2200)}
      onPointerCancel={() => resetSoon(2200)}
      onPointerLeave={(e) => e.pointerType === "mouse" && resetSoon(180)}
      style={{ touchAction: "pan-y" }}
      className="glass glass-dense w-full select-none rounded-2xl p-3.5 outline-offset-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-muted">
            Views over time
          </p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span ref={readout} className="tnum text-[2rem] font-extrabold leading-none text-accent">
              124K
            </span>
            <span ref={dayOut} className="tnum whitespace-nowrap text-xs text-muted">
              Day 24 of 24
            </span>
          </p>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-full border border-line bg-fg/5 px-2 py-1 text-[0.65rem] font-semibold uppercase tracking-wider text-fg/80">
          Sample data
        </span>
      </div>

      <div ref={svgBox} className="mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" aria-hidden="true">
          <defs>
            <linearGradient id="views-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0.34" />
              <stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0" />
            </linearGradient>
          </defs>
          {gridVals.map((g) => (
            <g key={g}>
              <line x1={PAD.l} x2={W - PAD.r} y1={yAt(g)} y2={yAt(g)} style={{ stroke: "var(--grid)" }} strokeDasharray={g === 0 ? undefined : "3 4"} />
              <text x={PAD.l - 6} y={yAt(g) + 3} textAnchor="end" fontSize="9" style={{ fill: "var(--muted)" }}>
                {g === 0 ? "0" : formatCompact(g)}
              </text>
            </g>
          ))}
          <path ref={area} fill="url(#views-fill)" />
          <path ref={line} fill="none" style={{ stroke: "var(--accent)" }} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <line ref={guide} y2={H - PAD.b} style={{ stroke: "var(--fg)" }} strokeOpacity="0.35" strokeDasharray="2 3" />
          <g ref={dotG}>
            {!reduced && <circle r="7" style={{ fill: "var(--accent)" }} opacity="0.5" className="ring-pulse" />}
            <circle r="4.5" style={{ fill: "var(--accent)", stroke: "var(--bg)" }} strokeWidth="2" />
          </g>
          <g ref={bubble}>
            <rect x="-22" y="-9" width="44" height="17" rx="8.5" style={{ fill: "var(--fg)" }} />
            <text ref={bubbleText} textAnchor="middle" y="3" fontSize="9" fontWeight="700" style={{ fill: "var(--bg)" }}>
              Day 24
            </text>
          </g>
        </svg>
      </div>
      <p className="mt-1 text-[0.68rem] leading-snug text-muted">
        Illustrative sample, not a client result.
      </p>
    </div>
  );
}
