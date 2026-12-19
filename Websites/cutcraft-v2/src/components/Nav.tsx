import { useEffect, useRef, useState } from "react";
import { navLinks } from "../data/content";
import { Logo } from "./Brand";
import { ThemeToggle } from "./ThemeToggle";

export function Nav({ onOrder }: { onOrder: () => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string>("");
  const menuBtn = useRef<HTMLButtonElement>(null);
  const firstLink = useRef<HTMLAnchorElement>(null);
  const wrap = useRef<HTMLElement>(null);

  // Highlight the section currently under the nav.
  useEffect(() => {
    const els = navLinks
      .map((l) => document.getElementById(l.id))
      .filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(e.target.id);
        });
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Close the mobile menu on Escape, and when the layout grows to desktop.
  useEffect(() => {
    if (!open) return;
    firstLink.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuBtn.current?.focus();
      }
    };
    const mq = window.matchMedia("(min-width: 768px)");
    const onMq = () => mq.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onMq);
    return () => {
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onMq);
    };
  }, [open]);

  const linkCls = (id: string) =>
    `rounded-full px-3.5 py-2 text-sm transition-colors ${
      active === id ? "text-accent" : "text-fg/80 hover:text-fg"
    }`;

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5 sm:pt-4">
      <nav
        ref={wrap}
        aria-label="Main"
        className="glass relative mx-auto flex max-w-5xl items-center justify-between rounded-full py-2 pl-4 pr-2 sm:pl-5"
        onBlur={(e) => {
          // Close the mobile menu when focus leaves the nav.
          if (open && !wrap.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
        }}
      >
        <a href="#top" aria-label="CutCraft home" className="rounded-full">
          <Logo />
        </a>

        <ul className="hidden items-center md:flex">
          {navLinks.map((l) => (
            <li key={l.id}>
              <a
                href={`#${l.id}`}
                className={linkCls(l.id)}
                aria-current={active === l.id ? "location" : undefined}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <a
            href="#order"
            onClick={(e) => {
              e.preventDefault();
              onOrder();
            }}
            className="hidden rounded-full bg-lime px-4 py-2 text-sm font-semibold text-ink transition hover:brightness-110 sm:inline-flex"
          >
            Get your first short
          </a>
          <button
            ref={menuBtn}
            type="button"
            className="grid h-10 w-10 place-items-center rounded-full border border-line bg-fg/5 md:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 8h16M4 16h16" />}
            </svg>
          </button>
        </div>

        {open && (
          <div
            id="mobile-menu"
            className="glass absolute inset-x-0 top-[calc(100%+8px)] rounded-3xl p-3 md:hidden"
            style={{ background: "var(--menu)" }}
          >
            <ul className="flex flex-col">
              {navLinks.map((l, i) => (
                <li key={l.id}>
                  <a
                    ref={i === 0 ? firstLink : undefined}
                    href={`#${l.id}`}
                    onClick={() => setOpen(false)}
                    className={`block rounded-2xl px-4 py-3 text-base ${
                      active === l.id ? "text-accent" : "text-fg"
                    }`}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
              <li className="mt-1">
                <a
                  href="#order"
                  onClick={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    onOrder();
                  }}
                  className="block rounded-2xl bg-lime px-4 py-3 text-center text-base font-semibold text-ink"
                >
                  Get your first short
                </a>
              </li>
            </ul>
          </div>
        )}
      </nav>
    </header>
  );
}
