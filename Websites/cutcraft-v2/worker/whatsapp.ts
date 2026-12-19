import { findByRef, latestByWhatsapp, tgConfigured } from "./orders.ts";
import { PLAN_NAME, formatCents } from "./pricing.ts";
import { alertOwner, enqueue } from "./queue.ts";
import { STATUS_LABEL, orderSummary } from "./telegram.ts";
import type { Env, MessageRow, OrderRow, Status } from "./types.ts";
import { REF_RE, SendError, hmacSha256Hex, json, nowIso, timingSafeEqual } from "./util.ts";

// Graph API error codes that clear up on their own (rate limits, throttling).
const TRANSIENT_CODES = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056]);

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim(); // template params can't contain newlines/tabs

export function failureHint(reason: string): string {
  return /131047|re-engage|24.?hour|window/i.test(reason)
    ? " The 24-hour reply window is closed. Ask the customer to message the business number first, or set up an approved template."
    : "";
}

interface Built {
  template: { name: string | undefined; params: string[] };
  text: string;
}

function build(env: Env, msg: MessageRow, order: OrderRow | null): Built {
  if (!order && msg.kind !== "reply") throw new SendError("order missing", true);
  const o = order as OrderRow;
  switch (msg.kind) {
    case "customer_confirmation": {
      const total = o.total_cents === null ? "Custom quote" : formatCents(o.total_cents);
      const summary = o.plan === "custom" ? "Custom quote" : `${PLAN_NAME[o.plan]} × ${o.quantity}`;
      return {
        template: { name: env.WA_TEMPLATE_ORDER_CONFIRMATION, params: [o.reference, summary, total] },
        text: `Hi! CutCraft here. We received your order ${o.reference} (${summary}${o.plan === "custom" ? "" : `, ${total}`}). We'll follow up by email at ${o.email}.`,
      };
    }
    case "status_update": {
      const status = (JSON.parse(msg.payload ?? "{}") as { status?: Status }).status ?? o.status;
      return {
        template: { name: env.WA_TEMPLATE_STATUS_UPDATE, params: [o.reference, STATUS_LABEL[status]] },
        text: `CutCraft order ${o.reference} is now: ${STATUS_LABEL[status]}.`,
      };
    }
    case "owner_alert":
      return {
        template: { name: env.WA_TEMPLATE_OWNER_ALERT, params: [o.reference, orderSummary(o), o.email] },
        text: `New CutCraft order ${o.reference}: ${orderSummary(o)} from ${o.email}.`,
      };
    case "reply":
      // Free-form replies only work inside the customer's 24-hour window, so no template.
      return { template: { name: undefined, params: [] }, text: msg.body ?? "" };
    default:
      throw new SendError(`unknown whatsapp kind ${msg.kind}`, true);
  }
}

/** Sends one queued WhatsApp message. Returns the WhatsApp message id (wamid). */
export async function sendOutbox(env: Env, msg: MessageRow, order: OrderRow | null): Promise<string> {
  if (!msg.peer) throw new SendError("no recipient", true);
  const built = build(env, msg, order);
  const to = msg.peer.replace(/^\+/, "");
  const body = built.template.name
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: built.template.name,
          language: { code: env.WA_TEMPLATE_LANG ?? "en_US" },
          components: [{ type: "body", parameters: built.template.params.map((p) => ({ type: "text", text: oneLine(p) })) }],
        },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body: built.text } };

  const version = env.WHATSAPP_API_VERSION ?? "v23.0";
  const res = await fetch(`https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let data: { messages?: { id: string }[]; error?: { code?: number; message?: string; error_data?: { details?: string } } } | null = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  const id = data?.messages?.[0]?.id;
  if (!res.ok || !id) {
    const code = data?.error?.code;
    const transient = res.status === 429 || res.status >= 500 || (code !== undefined && TRANSIENT_CODES.has(code));
    const detail = data?.error?.error_data?.details ?? data?.error?.message ?? res.statusText;
    throw new SendError(`whatsapp ${res.status}${code ? ` (${code})` : ""}: ${detail}`, !transient);
  }
  return id;
}

// ---------------------------------------------------------------- webhook

/** GET: Meta's one-time subscription handshake. */
export function verifySubscription(url: URL, env: Env): Response {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (mode === "subscribe" && env.WHATSAPP_VERIFY_TOKEN && timingSafeEqual(token, env.WHATSAPP_VERIFY_TOKEN)) {
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

interface WaMessage {
  id: string;
  from: string;
  type: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  [k: string]: unknown;
}
interface WaStatus {
  id: string;
  status: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}
interface WaPayload {
  object?: string;
  entry?: { changes?: { field?: string; value?: { messages?: WaMessage[]; statuses?: WaStatus[]; contacts?: { wa_id: string; profile?: { name?: string } }[] } }[] }[];
}

function textOf(m: WaMessage): string {
  if (m.type === "text") return m.text?.body ?? "";
  if (m.type === "button") return m.button?.text ?? "(button)";
  if (m.type === "interactive") return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "(interactive reply)";
  const media = m[m.type] as { caption?: string } | undefined;
  return `(${m.type}${media?.caption ? `: ${media.caption}` : ""})`;
}

export async function handleWebhook(request: Request, env: Env, kick: () => void): Promise<Response> {
  if (!env.WHATSAPP_APP_SECRET) return json({ error: "whatsapp_not_configured" }, 503);
  const raw = await request.text();
  const sig = (request.headers.get("x-hub-signature-256") ?? "").replace(/^sha256=/, "");
  const expected = await hmacSha256Hex(env.WHATSAPP_APP_SECRET, raw);
  if (!sig || !timingSafeEqual(sig, expected)) return json({ error: "bad_signature" }, 403);

  let payload: WaPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (payload.object !== "whatsapp_business_account") return json({ ok: true });

  try {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== "messages" || !change.value) continue;
        const names = new Map((change.value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? ""]));
        for (const s of change.value.statuses ?? []) await onStatus(env, s);
        for (const m of change.value.messages ?? []) await onInbound(env, m, names.get(m.from) ?? "");
      }
    }
    kick();
  } catch (e) {
    // Answer 200 anyway: Meta retries failed deliveries for days, and a bug on our side shouldn't cause a storm.
    console.error("whatsapp webhook failed", (e as Error).message);
  }
  return json({ ok: true });
}

async function onStatus(env: Env, s: WaStatus) {
  const row = await env.DB.prepare(
    "SELECT * FROM messages WHERE channel = 'whatsapp' AND direction = 'out' AND external_id = ?",
  )
    .bind(s.id)
    .first<MessageRow>();
  if (!row) return;
  if (s.status === "failed") {
    const e = s.errors?.[0];
    const reason = `${e?.code ?? ""} ${e?.error_data?.details ?? e?.message ?? e?.title ?? "failed"}`.trim();
    // 'undelivered' is terminal: the send itself succeeded, so the retry queue must not resend it.
    await env.DB.prepare("UPDATE messages SET status = 'undelivered', last_error = ? WHERE id = ?").bind(reason.slice(0, 500), row.id).run();
    const order = row.order_id ? await env.DB.prepare("SELECT reference FROM orders WHERE id = ?").bind(row.order_id).first<{ reference: string }>() : null;
    await alertOwner(
      env,
      row.order_id,
      `WhatsApp message (${row.kind}) to ${row.peer}${order ? ` for ${order.reference}` : ""} failed: ${reason}.${failureHint(reason)}`,
    );
    return;
  }
  if ((RANK[s.status] ?? 0) > (RANK[row.status] ?? 0)) {
    await env.DB.prepare("UPDATE messages SET status = ? WHERE id = ?").bind(s.status, row.id).run();
  }
}

async function onInbound(env: Env, m: WaMessage, name: string) {
  const from = `+${m.from}`;
  const text = textOf(m);
  const ref = REF_RE.exec(text)?.[0]?.toUpperCase() ?? null;
  const order = (ref ? await findByRef(env, ref) : null) ?? (await latestByWhatsapp(env, from));

  // Meta retries deliveries; the unique index on (channel, external_id) for inbound rows makes this idempotent.
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO messages (order_id, channel, direction, kind, peer, body, status, external_id, created_at)
     VALUES (?, 'whatsapp', 'in', 'message', ?, ?, 'received', ?, ?)`,
  )
    .bind(order?.id ?? null, from, text.slice(0, 2000), m.id, nowIso())
    .run();
  if (!ins.meta.changes || !tgConfigured(env)) return;

  await enqueue(env, {
    orderId: order?.id ?? null,
    channel: "telegram",
    kind: "wa_inbound",
    peer: env.TELEGRAM_CHAT_ID!,
    payload: { from, name, text: text.slice(0, 1500), ref: order?.reference ?? null },
  });
}
