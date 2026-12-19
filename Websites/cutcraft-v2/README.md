# CutCraft 2.0 — front end

React + Vite + TypeScript + Tailwind CSS v4, served by a Cloudflare Worker that also provides the API (D1 database, Telegram bot, WhatsApp). **See [SETUP.md](SETUP.md) for the back-end setup and deployment steps.**

```bash
npm install
npm run dev          # http://localhost:5173 (front end; proxies /api to `npm run cf:dev`)
npm run build        # type-check + production build into dist/
npm run test:worker  # back-end tests
```

Front end only, no back end: set `VITE_ORDERS_MODE=mock` (see below).

## Light and dark theme

Dark is the default. The sun/moon button in the nav switches themes and remembers the choice. Colors are CSS variables in `src/index.css` (`:root` for dark, `:root[data-theme="light"]` for light); use the semantic classes `text-fg`, `text-muted`, `text-accent`, `border-line`, `bg-fg/5` in components so both themes work. `ink`, `paper`, `mute` and `lime` are fixed brand colors for always-dark surfaces such as the phone mock-ups. The glass look is the `.glass` class (`.glass-dense` for panels over busy imagery).

## Where things live

| What | File |
| --- | --- |
| Copy, tiers, prices, portfolio media, sample chart data | `src/data/content.ts` |
| Theme tokens (colors, fonts), glass surface | `src/index.css` |
| Hero, chart, counter, background | `src/components/Hero.tsx`, `ViewsChart.tsx`, `Counter.tsx`, `Background.tsx` |
| Order form + validation | `src/components/Order.tsx`, `src/lib/orders.ts` |
| Totals | `src/lib/pricing.ts` |
| Logo (placeholder) | `src/components/Brand.tsx` |

## Replace the placeholder media

Edit the `works` array in `src/data/content.ts` and drop files into `public/media/`:

- `poster`: 9:16 image, about 540×960, WebP or JPG, ideally under 60 KB.
- `video`: 9:16 MP4 (H.264), about 540×960 or 720×1280, under a few MB.
- Set `placeholder: false` to remove the "Placeholder sample" label.
- `HERO_CLIP_ID` chooses which clip the hero card opens.
- Keep faces and captions in the middle of the frame: the hero card crops with `object-position: 50% 35%`.

Videos are never requested until a visitor presses play.

## Logo

`Logo` in `src/components/Brand.tsx` is a placeholder mark and wordmark. Replace its contents with the original CutCraft logo.

## Ordering

`src/lib/orders.ts` posts to `/api/orders`, implemented by `worker/index.ts`:

- Request: JSON `{ plan, quantity, email, whatsapp?, footageUrl, notes, hp_contact }` with an `Idempotency-Key` header. `hp_contact` is a hidden honeypot and is always empty for real visitors.
- Success: `201` (or `200` with `duplicate: true` for a retry) and `{ "reference": "CC-XXXXXX" }`, returned only after the order is stored in D1.
- `400 { error: "validation", fields }`: the form shows the messages next to the fields. Any other failure keeps the visitor's entries and offers a retry. A retry sends the same key and body; editing the form after a failure creates a new key. The same key with a different body is rejected with `409`.
- The server re-validates everything and computes the price itself. The total shown in the browser is display-only.

Preview the UI without a back end: set `VITE_ORDERS_MODE=mock` (see `.env.example`). Mock success screens are labelled "Demo mode" and nothing is stored. Add `?orderFail=1` to the URL to make the first attempt fail and see the retry flow.

## Content to confirm

- Standard scope (one clip up to 60 s, clean cuts, readable captions, one minor revision) is from the brief.
- Premium ($15) and Ultra ($25) scope, including 2 and 3 revisions, is a proposal. Edit `tiers` in `content.ts`.
- Chart and counter numbers are labelled sample data. Replace them only with real analytics.
