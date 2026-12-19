const enc = new TextEncoder();

export class HttpError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, fields?: Record<string, string>) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Thrown by Telegram/WhatsApp senders. `permanent` errors are not retried. */
export class SendError extends Error {
  permanent: boolean;
  constructor(message: string, permanent: boolean) {
    super(message);
    this.permanent = permanent;
  }
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

/** Constant-time string comparison (does not short-circuit on the first difference). */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// No 0/O/1/I/L so references are easy to read out loud. 31 symbols, so bytes are rejection-sampled to avoid modulo bias.
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const REF_RE = /CC-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}/i;

export function randomRef(): string {
  const limit = 256 - (256 % REF_ALPHABET.length); // 248: bytes at or above this would skew the distribution
  let out = "CC-";
  while (out.length < 9) {
    for (const b of crypto.getRandomValues(new Uint8Array(12))) {
      if (b < limit && out.length < 9) out += REF_ALPHABET[b % REF_ALPHABET.length];
    }
  }
  return out;
}

export const nowIso = () => new Date().toISOString();
export const addMs = (ms: number) => new Date(Date.now() + ms).toISOString();
