import { unitPriceCents } from "./pricing.ts";
import { STATUSES } from "./types.ts";
import type { Env, OrderRow, Status } from "./types.ts";
import { HttpError, addMs, nowIso, randomRef, sha256Hex } from "./util.ts";
import type { ValidOrder } from "./validate.ts";

export const RATE_LIMIT_PER_HOUR = 20;

export const tgConfigured = (env: Env) => !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
export const waConfigured = (env: Env) => !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

export async function findByKey(env: Env, key: string): Promise<OrderRow | null> {
  return env.DB.prepare("SELECT * FROM orders WHERE idempotency_key = ?").bind(key).first<OrderRow>();
}

export async function findByRef(env: Env, ref: string): Promise<OrderRow | null> {
  return env.DB.prepare("SELECT * FROM orders WHERE reference = ?").bind(ref.toUpperCase()).first<OrderRow>();
}

export async function latestByWhatsapp(env: Env, e164: string): Promise<OrderRow | null> {
  return env.DB.prepare("SELECT * FROM orders WHERE whatsapp = ? ORDER BY created_at DESC LIMIT 1")
    .bind(e164)
    .first<OrderRow>();
}

export async function listOrders(env: Env, status: Status | null, limit = 10): Promise<OrderRow[]> {
  const stmt = status
    ? env.DB.prepare("SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT ?").bind(status, limit)
    : env.DB.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT ?").bind(limit);
  return (await stmt.all<OrderRow>()).results;
}

export function isStatus(s: string): s is Status {
  return (STATUSES as string[]).includes(s);
}

function replay(existing: OrderRow, hash: string) {
  // Same key + same body = a retry of the same submission. Same key + different body = a bug or abuse.
  if (existing.request_hash !== hash) throw new HttpError(409, "idempotency_key_reused");
  return { order: existing, duplicate: true as const };
}

/** Outbound notifications created atomically with the order, only for channels that are configured. */
function outboxStatements(env: Env, o: OrderRow) {
  const now = nowIso();
  const ins = (channel: string, kind: string, peer: string | null) =>
    env.DB.prepare(
      `INSERT INTO messages (order_id, channel, direction, kind, peer, status, attempts, next_attempt_at, created_at)
       VALUES (?, ?, 'out', ?, ?, 'pending', 0, ?, ?)`,
    ).bind(o.id, channel, kind, peer, now, now);
  const out = [];
  if (tgConfigured(env)) out.push(ins("telegram", "owner_new_order", env.TELEGRAM_CHAT_ID!));
  if (waConfigured(env)) {
    if (o.whatsapp) out.push(ins("whatsapp", "customer_confirmation", o.whatsapp));
    if (env.WHATSAPP_OWNER_NUMBER) out.push(ins("whatsapp", "owner_alert", env.WHATSAPP_OWNER_NUMBER));
  }
  return out;
}

export async function createOrder(
  env: Env,
  v: ValidOrder,
  key: string,
  meta: { ip: string | null; ua: string | null },
): Promise<{ order: OrderRow; duplicate: boolean }> {
  const hash = await sha256Hex(JSON.stringify([v.plan, v.quantity, v.email, v.footageUrl, v.notes, v.whatsapp]));

  const existing = await findByKey(env, key);
  if (existing) return replay(existing, hash);

  const ipHash = meta.ip ? (await sha256Hex((env.IP_HASH_SALT ?? "cutcraft") + meta.ip)).slice(0, 32) : null;
  if (ipHash) {
    const since = addMs(-3_600_000);
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE ip_hash = ? AND created_at > ?")
      .bind(ipHash, since)
      .first<{ n: number }>();
    if ((row?.n ?? 0) >= RATE_LIMIT_PER_HOUR) throw new HttpError(429, "rate_limited");
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const now = nowIso();
    const unit = unitPriceCents(v.plan);
    const order: OrderRow = {
      id: crypto.randomUUID(),
      reference: randomRef(),
      idempotency_key: key,
      request_hash: hash,
      plan: v.plan,
      quantity: v.quantity,
      unit_price_cents: unit,
      total_cents: unit === null ? null : unit * v.quantity,
      currency: "USD",
      email: v.email,
      whatsapp: v.whatsapp,
      footage_url: v.footageUrl,
      notes: v.notes,
      status: "new",
      created_at: now,
      updated_at: now,
      ip_hash: ipHash,
      user_agent: meta.ua ? meta.ua.slice(0, 200) : null,
    };
    try {
      // One atomic batch: the order, its first status event and its notifications are stored together or not at all.
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO orders (id, reference, idempotency_key, request_hash, plan, quantity, unit_price_cents, total_cents,
             currency, email, whatsapp, footage_url, notes, status, created_at, updated_at, ip_hash, user_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          order.id, order.reference, order.idempotency_key, order.request_hash, order.plan, order.quantity,
          order.unit_price_cents, order.total_cents, order.currency, order.email, order.whatsapp, order.footage_url,
          order.notes, order.status, order.created_at, order.updated_at, order.ip_hash, order.user_agent,
        ),
        env.DB.prepare(
          "INSERT INTO status_events (order_id, from_status, to_status, actor, created_at) VALUES (?, NULL, 'new', 'system', ?)",
        ).bind(order.id, now),
        ...outboxStatements(env, order),
      ]);
    } catch (e) {
      if (/UNIQUE/i.test(String((e as Error)?.message ?? e))) {
        // Either a parallel request with the same key won the race, or the random reference collided.
        const again = await findByKey(env, key);
        if (again) return replay(again, hash);
        continue;
      }
      throw e;
    }
    return { order, duplicate: false };
  }
  throw new Error("could not allocate a unique reference");
}

export async function changeStatus(
  env: Env,
  ref: string,
  to: Status,
  actor: string,
): Promise<{ order: OrderRow; changed: boolean } | null> {
  const order = await findByRef(env, ref);
  if (!order) return null;
  if (order.status === to) return { order, changed: false };
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").bind(to, now, order.id),
    env.DB.prepare(
      "INSERT INTO status_events (order_id, from_status, to_status, actor, created_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(order.id, order.status, to, actor, now),
  ]);
  return { order: { ...order, status: to, updated_at: now }, changed: true };
}

/** Privacy: drop IP hashes and user agents after 30 days. Run from the cron trigger. */
export async function purgeOldMetadata(env: Env) {
  await env.DB.prepare(
    "UPDATE orders SET ip_hash = NULL, user_agent = NULL WHERE created_at < ? AND (ip_hash IS NOT NULL OR user_agent IS NOT NULL)",
  )
    .bind(addMs(-30 * 86_400_000))
    .run();
}
