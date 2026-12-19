import { tgConfigured, waConfigured } from "./orders.ts";
import type { Env, OrderRow } from "./types.ts";
import { nowIso } from "./util.ts";

export async function enqueue(
  env: Env,
  m: {
    orderId: string | null;
    channel: "telegram" | "whatsapp";
    kind: string;
    peer: string | null;
    body?: string | null;
    payload?: unknown;
  },
) {
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO messages (order_id, channel, direction, kind, peer, body, payload, status, attempts, next_attempt_at, created_at)
     VALUES (?, ?, 'out', ?, ?, ?, ?, 'pending', 0, ?, ?)`,
  )
    .bind(m.orderId, m.channel, m.kind, m.peer, m.body ?? null, m.payload ? JSON.stringify(m.payload) : null, now, now)
    .run();
}

/** Tell the team on Telegram that something needs a human. No-op if Telegram isn't configured. */
export async function alertOwner(env: Env, orderId: string | null, text: string) {
  if (!tgConfigured(env)) return;
  await enqueue(env, { orderId, channel: "telegram", kind: "alert", peer: env.TELEGRAM_CHAT_ID!, body: text });
}

/** WhatsApp status update for the customer, when they gave a number and WhatsApp is configured. */
export async function enqueueCustomerStatus(env: Env, order: OrderRow) {
  if (!order.whatsapp || !waConfigured(env)) return false;
  if (!["accepted", "delivered", "cancelled"].includes(order.status)) return false;
  await enqueue(env, {
    orderId: order.id,
    channel: "whatsapp",
    kind: "status_update",
    peer: order.whatsapp,
    payload: { status: order.status },
  });
  return true;
}

