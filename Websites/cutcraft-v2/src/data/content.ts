// Single source of truth for copy, tiers, portfolio media and sample metrics.
// To replace placeholder media, see the `works` array and README.md.

export type PlanId = "standard" | "premium" | "ultra" | "custom";
export type TierId = Exclude<PlanId, "custom">;
export type LayerId = "cuts" | "captions" | "zoom" | "sound" | "motion" | "broll";
export type PlatformId = "shorts" | "tiktok" | "reels";

export interface Tier {
  id: TierId;
  name: string;
  price: number; // USD per short
  tagline: string;
  features: string[];
  layers: LayerId[];
}

// NOTE: Standard scope comes from the brief. Premium and Ultra scope is a
// PROPOSAL (extra layers + revision counts) — confirm before launch.
export const tiers: Tier[] = [
  {
    id: "standard",
    name: "Standard",
    price: 10,
    tagline: "A clean, readable short.",
    features: [
      "1 vertical clip, up to 60 seconds",
      "Clean cuts, no dead air",
      "Readable captions",
      "1 minor revision",
    ],
    layers: ["cuts", "captions"],
  },
  {
    id: "premium",
    name: "Premium",
    price: 15,
    tagline: "Captions that move with the voice.",
    features: [
      "1 vertical clip, up to 60 seconds",
      "Animated word-by-word captions",
      "Punch-in zooms on key lines",
      "Music bed and sound polish",
      "2 minor revisions",
    ],
    layers: ["cuts", "captions", "zoom", "sound"],
  },
  {
    id: "ultra",
    name: "Ultra",
    price: 25,
    tagline: "The full treatment.",
    features: [
      "1 vertical clip, up to 60 seconds",
      "Branded caption style",
      "Custom motion graphics and lower thirds",
      "B-roll and visual inserts",
      "3 minor revisions",
    ],
    layers: ["cuts", "captions", "zoom", "sound", "motion", "broll"],
  },
];

export const layerLabels: Record<LayerId, string> = {
  cuts: "Clean cuts",
  captions: "Captions",
  zoom: "Punch-in zooms",
  sound: "Sound polish",
  motion: "Motion graphics",
  broll: "B-roll",
};

export const customQuote = {
  title: "Custom quote",
  blurb:
    "Finding highlights in a full episode, editing a series, custom motion graphics, B-roll, or a bigger brief.",
};

export interface Work {
  id: TierId;
  tier: TierId;
  title: string;
  blurb: string;
  platforms: PlatformId[];
  poster: string; // replace with your own poster (9:16, ~540x960 webp/jpg)
  video: string; // replace with your own clip (9:16 mp4, H.264)
  placeholder: boolean; // set to false once the real clip is in place
}

// Replace each `poster` and `video` path to swap in final portfolio media.
export const works: Work[] = [
  {
    id: "standard",
    tier: "standard",
    title: "The clean cut",
    blurb: "One strong moment, trimmed tight with captions you can read at a glance.",
    platforms: ["shorts", "tiktok", "reels"],
    poster: "/media/posters/standard.webp",
    video: "/media/videos/standard.mp4",
    placeholder: true,
  },
  {
    id: "premium",
    tier: "premium",
    title: "The punch-in",
    blurb: "Word-by-word captions and punch-in zooms that follow the energy of the voice.",
    platforms: ["shorts", "tiktok", "reels"],
    poster: "/media/posters/premium.webp",
    video: "/media/videos/premium.mp4",
    placeholder: true,
  },
  {
    id: "ultra",
    tier: "ultra",
    title: "The full treatment",
    blurb: "Branded captions, a lower third and B-roll inserts, cut to the beat.",
    platforms: ["shorts", "tiktok", "reels"],
    poster: "/media/posters/ultra.webp",
    video: "/media/videos/ultra.mp4",
    placeholder: true,
  },
];

// Which portfolio clip the hero card opens.
export const HERO_CLIP_ID: Work["id"] = "premium";

export const platformNames: Record<PlatformId, string> = {
  shorts: "YouTube Shorts",
  tiktok: "TikTok",
  reels: "Instagram Reels",
};

// Illustrative sample metrics only. NOT client results.
// Values are in views; the final point is 124,000 (reads "124K").
export const SAMPLE_VIEWS: number[] = [
  4000, 6000, 5000, 9000, 14000, 12000, 18000, 25000, 22000, 31000, 40000, 38000,
  52000, 61000, 58000, 70000, 82000, 79000, 94000, 101000, 98000, 110000, 118000, 124000,
];
export const SAMPLE_COUNTER_TARGET = 3_600_000;

export const steps = [
  {
    title: "Send the footage",
    body: "Share a link to the episode, plus a timestamp or a trimmed segment of the moment you want.",
  },
  {
    title: "Pick the moment",
    body: "Timestamped edit: you choose the moment. Full-episode review: we find the highlights and quote it.",
  },
  {
    title: "Edit, caption, reframe",
    body: "We cut it tight, add captions and reframe to 9:16, with the layers your tier includes.",
  },
  {
    title: "Review and deliver",
    body: "You get a vertical MP4 ready to post, plus the revisions listed in your tier.",
  },
];

export const navLinks = [
  { id: "work", label: "Work" },
  { id: "services", label: "Services" },
  { id: "process", label: "Process" },
  { id: "pricing", label: "Pricing" },
  { id: "order", label: "Order" },
] as const;
