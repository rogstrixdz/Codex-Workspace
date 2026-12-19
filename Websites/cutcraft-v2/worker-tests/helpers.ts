// Test harness: a D1-compatible wrapper over node:sqlite, a fetch recorder for Telegram / WhatsApp,
// and a fake ExecutionContext. Everything here runs under plain Node (`npm run test:worker`).
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker/index.ts";
import { createOrder } from "../worker/orders.ts";
import type { Env, OrderRow } from "../worker/types.ts";
import { parseOrder } from "../worker/validate.ts";

class Stmt {
  db: DatabaseSync;
  sql: string;
  params: unknown[];
  constructor(db: DatabaseSync, sql: string, params: unknown[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params.map((p) => (p === undefined ? null : p));
  }
  bind(...p: unknown[]) {
    return new Stmt(this.db, this.sql, p);
  }
  async first<T>(): Promise<T | null> {
    const r = this.db.prepare(this.sql).get(...(this.params as never[]));
    return r ? ({ ...r } as T) : null;
  }
  async all<T>() {
    const results = this.db.prepare(this.sql).all(...(this.params as never[])).map((r) => ({ ...r })) as T[];
    return { results, success: true, meta: {} };
  }
  runSync() {
    const r = this.db.prepare(this.sql).run(...(this.params as never[]));
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async run() {
    return this.runSync();
  }
}

export function createD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  return {
    raw: db,
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => s.runSync());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: any;
  service: "telegram" | "whatsapp" | "other";
  api: string; // telegram method name, or "messages"
}
type Handler = (c: Call) => Response | undefined;

export function mockFetch(handler?: Handler) {
  const calls: Call[] = [];
  let tgId = 1000;
  let waId = 1;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(typeof input === "string" ? input : input.url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const service = url.includes("api.telegram.org") ? "telegram" : url.includes("graph.facebook.com") ? "whatsapp" : "other";
    const api = service === "telegram" ? url.split("/").pop()! : service === "whatsapp" ? "messages" : url;
    const call: Call = { url, method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers).entries()), body, service, api };
    calls.push(call);
    const custom = handler?.(call);
    if (custom) return custom;
    if (service === "telegram") {
      return Response.json({ ok: true, result: api === "sendMessage" ? { message_id: tgId++ } : true });
    }
    if (service === "whatsapp") return Response.json({ messages: [{ id: `wamid.${waId++}` }] });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
    of: (service: Call["service"], api?: string) => calls.filter((c) => c.service === service && (!api || c.api === api)),
  };
}

export function fakeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    passThroughOnException() {},
    async flush() {
      while (pending.length) await pending.shift();
    },
  };
}

export function makeEnv(over: Partial<Env> = {}): Env & { DB: ReturnType<typeof createD1> } {
  return {
    DB: createD1(),
    TELEGRAM_BOT_TOKEN: "tg-token",
    TELEGRAM_WEBHOOK_SECRET: "tgsecret",
    TELEGRAM_CHAT_ID: "-100123",
    WHATSAPP_ACCESS_TOKEN: "wa-token",
    WHATSAPP_PHONE_NUMBER_ID: "555",
    WHATSAPP_VERIFY_TOKEN: "verify-me",
    WHATSAPP_APP_SECRET: "appsecret",
    ...over,
  } as never;
}

export const bareEnv = () => ({ DB: createD1() }) as never as Env;

export function orderReq(body: unknown, key = "key-" + Math.random().toString(36).slice(2, 12), extra: Record<string, string> = {}) {
  return new Request("https://site.test/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key, ...extra },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export const good = (over: Record<string, unknown> = {}) => ({
  plan: "premium",
  quantity: 3,
  email: "Host@Podcast.com",
  footageUrl: "https://example.com/episode",
  notes: "41:20-42:15, punchy captions",
  whatsapp: "+251 91 123 4567",
  ...over,
});

export const run = (env: Env, ctx: ReturnType<typeof fakeCtx>, req: Request) => worker.fetch(req, env, ctx as never);

/** Creates an order. By default its first notifications are marked already-sent, so tests only see what they trigger. */
export async function seedOrder(env: Env, over: Record<string, unknown> = {}, ip: string | null = null, pending = false): Promise<OrderRow> {
  const parsed = parseOrder(good(over));
  if (!parsed.ok) throw new Error("seed invalid: " + JSON.stringify(parsed.errors));
  const { order } = await createOrder(env, parsed.value, "seed-" + Math.random().toString(36).slice(2, 12), { ip, ua: "test" });
  if (!pending) (env as any).DB.raw.prepare("UPDATE messages SET status = 'sent', external_id = 'seed-' || id WHERE order_id = ?").run(order.id);
  return order;
}

export const rows = <T = any>(env: any, sql: string, ...p: unknown[]): T[] => env.DB.raw.prepare(sql).all(...p).map((r: any) => ({ ...r }));

export function tgUpdate(env: Env, update: unknown, secret = env.TELEGRAM_WEBHOOK_SECRET) {
  return new Request("https://site.test/api/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) },
    body: JSON.stringify(update),
  });
}

let updateId = 1;
export const tgText = (text: string, userId = 42, chatId = -100123) => ({
  update_id: updateId++,
  message: { message_id: 1, text, from: { id: userId }, chat: { id: chatId } },
});
export const tgButton = (data: string, userId = 42, chatId = -100123) => ({
  update_id: updateId++,
  callback_query: { id: "cbq" + updateId, from: { id: userId }, data, message: { message_id: 77, chat: { id: chatId } } },
});

export function waReq(payload: unknown, secret = "appsecret", sign = true) {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
  const sig = sign ? "sha256=" + createHmac("sha256", secret).update(raw).digest("hex") : "";
  return new Request("https://site.test/api/whatsapp/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", ...(sig ? { "x-hub-signature-256": sig } : {}) },
    body: raw,
  });
}
export const waInbound = (from: string, text: string, id = "wamid.IN" + Math.random().toString(36).slice(2, 8), name = "Sam") => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: from, profile: { name } }], messages: [{ id, from, type: "text", text: { body: text } }] } }] }],
});
export const waStatus = (id: string, status: string, errors?: unknown[]) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { statuses: [{ id, status, ...(errors ? { errors } : {}) }] } }] }],
});
