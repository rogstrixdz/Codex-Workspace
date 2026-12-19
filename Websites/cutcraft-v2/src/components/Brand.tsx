import { PLATFORM_PATHS } from "../data/platformPaths";
import { platformNames, type PlatformId } from "../data/content";

/**
 * PLACEHOLDER logo. Swap this component's contents for the original CutCraft
 * logo/wordmark (e.g. an <img src="/brand/logo.svg">) — it is used by Nav and Footer.
 */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-extrabold tracking-tight ${className}`}>
      <svg viewBox="0 0 64 64" className="h-7 w-7" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill="#c8ff3e" />
        <path d="M23 18 47 32 23 46Z" fill="#0a0a0b" />
        <path d="M13 51 51 13" stroke="#0a0a0b" strokeWidth="5" strokeLinecap="round" />
      </svg>
      <span className="text-[1.15rem] leading-none">
        Cut<span className="text-accent">Craft</span>
      </span>
    </span>
  );
}

export function PlatformIcon({ id, className = "h-4 w-4" }: { id: PlatformId; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d={PLATFORM_PATHS[id]} />
    </svg>
  );
}

export function PlatformRow({ className = "" }: { className?: string }) {
  const ids: PlatformId[] = ["shorts", "tiktok", "reels"];
  return (
    <ul className={`flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted ${className}`}>
      {ids.map((id) => (
        <li key={id} className="inline-flex items-center gap-2">
          <PlatformIcon id={id} className="h-[18px] w-[18px] text-fg" />
          <span>{platformNames[id]}</span>
        </li>
      ))}
    </ul>
  );
}

export function PlatformChips({ ids }: { ids: PlatformId[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Formatted for">
      {ids.map((id) => (
        <li
          key={id}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-fg/[0.04] px-2.5 py-1 text-xs text-muted"
        >
          <PlatformIcon id={id} className="h-3.5 w-3.5 text-fg" />
          {platformNames[id]}
        </li>
      ))}
    </ul>
  );
}
