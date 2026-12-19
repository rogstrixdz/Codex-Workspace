import { useEffect, useRef } from "react";
import { useReducedMotion } from "../lib/hooks";

/**
 * Fixed backdrop: soft colour blobs (what the glass panels refract) plus a dot-field. Dots near the pointer
 * grow, brighten to the accent colour and are pushed away; the grid drifts with scroll and the blobs
 * drift with the pointer and scroll. Without a pointer (touch), a slow idle path keeps it alive.
 * Colours come from the active theme's CSS variables. Reduced motion draws one static frame.
 * Also feeds the glass specular highlight: --gx / --gy on the .glass panel under the pointer.
 */
export function Background() {
  const ref = useRef<HTMLCanvasElement>(null);
  const blobs = useRef<(HTMLDivElement | null)[]>([]);
  const reduced = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let spacing = 40;
    const ptr = { x: -9999, y: -9999, tx: -9999, ty: -9999, last: 0 };
    let scrollY = window.scrollY;

    // Theme colours, re-read whenever data-theme changes.
    let dot = "243,239,230";
    let hot = "200,255,62";
    let baseAlpha = 0.1;
    let glow = "rgba(200,255,62,0.1)";
    const readTheme = () => {
      const cs = getComputedStyle(document.documentElement);
      dot = cs.getPropertyValue("--dot").trim() || dot;
      hot = cs.getPropertyValue("--dot-hot").trim() || hot;
      baseAlpha = parseFloat(cs.getPropertyValue("--dot-alpha")) || baseAlpha;
      glow = cs.getPropertyValue("--glow").trim() || glow;
      if (reduced) draw(0);
    };

    // Blob positions: base anchors (fraction of viewport) plus pointer / scroll parallax and a slow drift.
    const anchors = [
      { x: 0.12, y: 0.18, s: 0.62, k: 38, d: 0 },
      { x: 0.88, y: 0.3, s: 0.56, k: -52, d: 2.1 },
      { x: 0.5, y: 0.92, s: 0.6, k: 26, d: 4.2 },
    ];
    const placeBlobs = (now: number) => {
      const nx = w ? (ptr.x < -999 ? 0.5 : ptr.x / w) - 0.5 : 0;
      const ny = h ? (ptr.y < -999 ? 0.5 : ptr.y / h) - 0.5 : 0;
      anchors.forEach((a, i) => {
        const el = blobs.current[i];
        if (!el) return;
        const size = Math.max(w, h) * a.s;
        const drift = reduced ? 0 : 1;
        const x = a.x * w - size / 2 + nx * a.k * 2 + drift * 30 * Math.sin(now / 7000 + a.d);
        const y = a.y * h - size / 2 + ny * a.k * 2 - scrollY * 0.05 * (i + 1) + drift * 26 * Math.cos(now / 8200 + a.d);
        el.style.width = el.style.height = `${size}px`;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      });
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      spacing = w < 640 ? 34 : 40;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduced) draw(0);
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      placeBlobs(now);

      // Idle drift when the pointer hasn't moved for a while.
      if (!reduced && now - ptr.last > 4000) {
        ptr.tx = w * (0.5 + 0.32 * Math.sin(now / 4200));
        ptr.ty = h * (0.45 + 0.28 * Math.cos(now / 5300));
      }
      ptr.x += (ptr.tx - ptr.x) * 0.12;
      ptr.y += (ptr.ty - ptr.y) * 0.12;

      // Soft glow under the pointer.
      if (!reduced) {
        const g = ctx.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, 260);
        g.addColorStop(0, glow);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      const offY = reduced ? 0 : (-scrollY * 0.18) % spacing;
      const R = 190;
      for (let gy = -1; gy * spacing + offY < h + spacing; gy++) {
        for (let gx = 0; gx * spacing < w + spacing; gx++) {
          let x = gx * spacing + spacing / 2;
          let y = gy * spacing + offY + spacing / 2;
          let infl = 0;
          if (!reduced) {
            const dx = x - ptr.x;
            const dy = y - ptr.y;
            const d = Math.hypot(dx, dy);
            if (d < R) {
              infl = (1 - d / R) ** 2;
              const push = infl * 14;
              x += (dx / (d || 1)) * push;
              y += (dy / (d || 1)) * push;
            }
          }
          const wave = reduced ? 0 : 0.04 * Math.sin(now / 1600 + gx * 0.5 + gy * 0.6);
          const alpha = baseAlpha + wave + infl * 0.75;
          ctx.fillStyle =
            infl > 0.04 ? `rgba(${hot},${alpha})` : `rgba(${dot},${Math.max(0.04, alpha)})`;
          ctx.beginPath();
          ctx.arc(x, y, 1 + infl * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const loop = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(loop);
    };

    const onMove = (e: PointerEvent) => {
      ptr.tx = e.clientX;
      ptr.ty = e.clientY;
      ptr.last = performance.now();
      // Glass specular: tell the panel under the cursor where the light is.
      const glass = (e.target as Element | null)?.closest?.<HTMLElement>(".glass");
      if (glass) {
        const r = glass.getBoundingClientRect();
        glass.style.setProperty("--gx", `${(e.clientX - r.left).toFixed(0)}px`);
        glass.style.setProperty("--gy", `${(e.clientY - r.top).toFixed(0)}px`);
      }
    };
    const onScroll = () => {
      scrollY = window.scrollY;
      if (reduced) draw(0);
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduced) raf = requestAnimationFrame(loop);
    };

    const mo = new MutationObserver(readTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    readTheme();
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    if (!reduced) raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [reduced]);

  const blobVars = ["--blob-1", "--blob-2", "--blob-3"];
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-20 overflow-hidden">
        {blobVars.map((v, i) => (
          <div
            key={v}
            ref={(el) => {
              blobs.current[i] = el;
            }}
            className="absolute left-0 top-0 rounded-full will-change-transform"
            style={{ background: `radial-gradient(closest-side, var(${v}), transparent)` }}
          />
        ))}
      </div>
      <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10" />
    </>
  );
}
