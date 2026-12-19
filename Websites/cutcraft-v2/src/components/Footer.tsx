import { Logo, PlatformRow } from "./Brand";

export function Footer() {
  return (
    <footer className="border-t border-line px-5 py-12 sm:px-8">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Logo />
          <p className="mt-3 max-w-sm text-sm text-muted">
            Captioned vertical shorts from your podcast. Chart and counter figures on this page are illustrative samples, not client results.
          </p>
        </div>
        <PlatformRow />
      </div>
    </footer>
  );
}
