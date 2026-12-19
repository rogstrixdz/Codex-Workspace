import { createOrder, purgeOldMetadata } from "./orders.ts";
import { processOutbox } from "./outbox.ts";
import * as telegram from "./telegram.ts";
import type { Env } from "./types.ts";
import { HttpError, json } from "./util.ts";
import { parseOrder } from "./validate.ts";
import * as whatsapp from "./whatsapp.ts";

const MAX_BODY_BYTES = 16 * 1024;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

async function postOrder(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    throw new HttpError(415, "unsupported_media_type");
  }
  const key = request.headers.get("idempotency-key") ?? "";
  if (!KEY_RE.test(key)) throw new HttpError(400, "missing_idempotency_key");

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_json");
  }

  const parsed = parseOrder(body);
  if (!parsed.ok) throw new HttpError(400, "validation", parsed.errors);

  // Success is only reported after the D1 batch has committed.
  const { order, duplicate } = await createOrder(env, parsed.value, key, {
    ip: request.headers.get("cf-connecting-ip"),
    ua: request.headers.get("user-agent"),
  });

  // Notifications are best effort and retried from the queue; they never delay or fail the response.
  if (!duplicate) ctx.waitUntil(processOutbox(env).catch((e) => console.error("outbox", (e as Error).message)));

  return json({ reference: order.reference, duplicate }, duplicate ? 200 : 201);
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const kick = () => void ctx.waitUntil(processOutbox(env).catch((e) => console.error("outbox", (e as Error).message)));

  const only = (...methods: string[]) => {
    if (!methods.includes(request.method)) {
      throw Object.assign(new HttpError(405, "method_not_allowed"), { allow: methods.join(", ") });
    }
  };

  switch (path) {
    case "/api/health": {
      only("GET");
      const db = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>().then((r) => r?.ok === 1, () => false);
      return json({
        ok: db,
        db,
        telegram: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID && env.TELEGRAM_WEBHOOK_SECRET),
        whatsapp: !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN),
      }, db ? 200 : 503);
    }
    case "/api/orders":
      only("POST");
      return postOrder(request, env, ctx);
    case "/api/telegram/webhook":
      only("POST");
      return telegram.handleWebhook(request, env, kick);
    case "/api/whatsapp/webhook":
      only("GET", "POST");
      return request.method === "GET" ? whatsapp.verifySubscription(url, env) : whatsapp.handleWebhook(request, env, kick);
    default:
      if (path.startsWith("/api/")) throw new HttpError(404, "not_found");
      return env.ASSETS ? env.ASSETS.fetch(request) : json({ error: "not_found" }, 404);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(request, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) {
        const allow = (e as HttpError & { allow?: string }).allow;
        return json({ error: e.code, ...(e.fields ? { fields: e.fields } : {}) }, e.status, allow ? { allow } : {});
      }
      console.error("unhandled", (e as Error)?.stack ?? e);
      return json({ error: "internal_error" }, 500);
    }
  },

  // Cron: retry failed notifications and tidy old metadata.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        await processOutbox(env, 25);
        await purgeOldMetadata(env);
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
