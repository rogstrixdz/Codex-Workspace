import { alertOwner } from "./queue.ts";
import * as telegram from "./telegram.ts";
import * as whatsapp from "./whatsapp.ts";
import type { Env, MessageRow, OrderRow } from "./types.ts";
import { SendError, addMs, nowIso } from "./util.ts";

const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]; // after attempts 1..4
const LEASE_MS = 2 * 60_000;

async function send(env: Env, msg: MessageRow, order: OrderRow | null): Promise<string | null> {
  if (msg.channel === "telegram") return telegram.sendOutbox(env, msg, order);
  return whatsapp.sendOutbox(env, msg, order);
}

/**
 * Sends due outbound messages. Safe to call from several places at once (request tail + cron):
 * each row is claimed with a short lease before sending, so it is never sent twice in parallel.
 */
export async function processOutbox(env: Env, limit = 10): Promise<{ sent: number; failed: number }> {
  const now = nowIso();
  const due = await env.DB.prepare(
    `SELECT * FROM messages
     WHERE direction = 'out' AND status IN ('pending','failed','sending') AND attempts < ? AND next_attempt_at <= ?
     ORDER BY id LIMIT ?`,
  )
    .bind(MAX_ATTEMPTS, now, limit)
    .all<MessageRow>();

  let sent = 0;
  let failed = 0;
  for (const msg of due.results) {
    const claim = await env.DB.prepare(
      `UPDATE messages SET status = 'sending', attempts = attempts + 1, next_attempt_at = ?
       WHERE id = ? AND status IN ('pending','failed','sending') AND next_attempt_at <= ?`,
    )
      .bind(addMs(LEASE_MS), msg.id, nowIso())
      .run();
    if (!claim.meta.changes) continue; // someone else has it
    const attempts = msg.attempts + 1;
    try {
      const order = msg.order_id
        ? await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(msg.order_id).first<OrderRow>()
        : null;
      const externalId = await send(env, msg, order);
      await env.DB.prepare(
        "UPDATE messages SET status = 'sent', external_id = ?, sent_at = ?, last_error = NULL WHERE id = ?",
      )
        .bind(externalId, nowIso(), msg.id)
        .run();
      sent++;
    } catch (e) {
      failed++;
      const err = e as Error;
      const permanent = e instanceof SendError ? e.permanent : false;
      const dead = permanent || attempts >= MAX_ATTEMPTS;
      await env.DB.prepare("UPDATE messages SET status = ?, last_error = ?, next_attempt_at = ? WHERE id = ?")
        .bind(dead ? "dead" : "failed", String(err.message ?? err).slice(0, 500), addMs(BACKOFF_MS[attempts - 1] ?? 3_600_000), msg.id)
        .run();
      if (dead) await onDead(env, msg, String(err.message ?? err));
    }
  }
  return { sent, failed };
}

async function onDead(env: Env, msg: MessageRow, reason: string) {
  // A dead Telegram message can't be reported on Telegram. WhatsApp failures can.
  if (msg.channel !== "whatsapp") return;
  const order = msg.order_id ? await findOrder(env, msg.order_id) : null;
  const ref = order?.reference ?? "unknown order";
  const hint = /131047|window|re-engage/i.test(reason)
    ? " The 24-hour reply window is closed: ask the customer to message the business number first, or use an approved template."
    : "";
  await alertOwner(
    env,
    msg.order_id,
    `WhatsApp message (${msg.kind}) to ${msg.peer} for ${ref} could not be delivered: ${reason.slice(0, 200)}.${hint}`,
  );
}

async function findOrder(env: Env, id: string) {
  return env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<OrderRow>();
}
