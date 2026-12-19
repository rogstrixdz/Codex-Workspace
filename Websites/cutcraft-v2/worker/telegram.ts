import { changeStatus, findByRef, isStatus, listOrders } from "./orders.ts";
import { PLAN_NAME, formatCents } from "./pricing.ts";
import { enqueue, enqueueCustomerStatus } from "./queue.ts";
import { STATUSES } from "./types.ts";
import type { Env, MessageRow, OrderRow, Status } from "./types.ts";
import { REF_RE, SendError, escapeHtml, json, nowIso, timingSafeEqual } from "./util.ts";

export const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  accepted: "Accepted",
  in_progress: "In progress",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const STATUS_ICON: Record<Status, string> = { new: "🆕", accepted: "✅", in_progress: "🛠", delivered: "📦", cancelled: "✖️" };

export function orderSummary(o: OrderRow): string {
  if (o.plan === "custom") return "Custom quote";
  return `${PLAN_NAME[o.plan]} × ${o.quantity} — ${formatCents(o.total_cents ?? 0)}`;
}

export function renderOrder(o: OrderRow, title = "Order"): string {
  const lines = [
    `<b>${STATUS_ICON[o.status]} ${title}</b> <code>${o.reference}</code>`,
    `${escapeHtml(orderSummary(o))}`,
    `Status: <b>${STATUS_LABEL[o.status]}</b>`,
    `✉️ ${escapeHtml(o.email)}`,
  ];
  if (o.whatsapp) lines.push(`📱 ${escapeHtml(o.whatsapp)} (WhatsApp)`);
  if (o.footage_url) lines.push(`🔗 <a href="${escapeHtml(o.footage_url)}">Footage link</a>`);
  if (o.notes) lines.push(`📝 ${escapeHtml(o.notes.length > 700 ? o.notes.slice(0, 700) + "…" : o.notes)}`);
  lines.push(`🕒 ${o.created_at.replace("T", " ").slice(0, 16)} UTC`);
  return lines.join("\n");
}

export function orderKeyboard(o: OrderRow) {
  const btn = (s: Status, label: string) => ({ text: label, callback_data: `st:${o.reference}:${s}` });
  const all: [Status, string][] = [
    ["accepted", "✅ Accept"],
    ["in_progress", "🛠 In progress"],
    ["delivered", "📦 Delivered"],
    ["cancelled", "✖️ Cancel"],
  ];
  const buttons = all.filter(([s]) => s !== o.status).map(([s, l]) => btn(s, l));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return { inline_keyboard: rows };
}

async function tg<T = unknown>(env: Env, method: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let data: { ok?: boolean; result?: T; error_code?: number; description?: string } | null = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok || !data?.ok) {
    const code = data?.error_code ?? res.status;
    // 429 and 5xx heal themselves; 400/401/403/404 (bad chat id, bot blocked, bad token) do not.
    throw new SendError(`telegram ${method} ${code}: ${data?.description ?? res.statusText}`, !(code === 429 || code >= 500));
  }
  return data.result as T;
}

/** Sends one queued Telegram message. Returns the Telegram message id. */
export async function sendOutbox(env: Env, msg: MessageRow, order: OrderRow | null): Promise<string> {
  const chat_id = msg.peer ?? env.TELEGRAM_CHAT_ID;
  let text: string;
  let reply_markup: unknown;
  if (msg.kind === "owner_new_order") {
    if (!order) throw new SendError("order missing", true);
    text = renderOrder(order, "New order");
    reply_markup = orderKeyboard(order);
  } else if (msg.kind === "wa_inbound") {
    const p = JSON.parse(msg.payload ?? "{}") as { from: string; name?: string; text: string; ref?: string | null };
    text =
      `💬 <b>WhatsApp message</b> from ${escapeHtml(p.name ? `${p.name} (${p.from})` : p.from)}` +
      (p.ref ? ` · order <code>${p.ref}</code>` : "") +
      `\n\n${escapeHtml(p.text)}` +
      (p.ref ? `\n\nReply with: <code>/reply ${p.ref} your message</code>` : "");
  } else {
    text = `⚠️ ${escapeHtml(msg.body ?? "")}`;
  }
  const r = await tg<{ message_id: number }>(env, "sendMessage", {
    chat_id,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(reply_markup ? { reply_markup } : {}),
  });
  return String(r.message_id);
}

// ---------------------------------------------------------------- webhook

interface TgUser { id: number }
interface TgUpdate {
  update_id: number;
  message?: { message_id: number; text?: string; from?: TgUser; chat: { id: number } };
  callback_query?: {
    id: string;
    from: TgUser;
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
}

function isAdmin(env: Env, userId: number | undefined, chatId: number | undefined): boolean {
  const ids = (env.TELEGRAM_ADMIN_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length) return userId !== undefined && ids.includes(String(userId));
  // No explicit admin list: anyone in the configured team chat is trusted.
  return chatId !== undefined && !!env.TELEGRAM_CHAT_ID && String(chatId) === String(env.TELEGRAM_CHAT_ID);
}

const HELP =
  "<b>CutCraft bot</b>\n" +
  "/orders [status] — latest orders\n" +
  "/order CC-XXXXXX — one order, with status buttons\n" +
  "/status CC-XXXXXX accepted|in_progress|delivered|cancelled\n" +
  "/reply CC-XXXXXX message — send a WhatsApp message to the customer\n" +
  "/id — show this chat's id";

async function say(env: Env, chat_id: number | string, text: string, extra: Record<string, unknown> = {}) {
  try {
    await tg(env, "sendMessage", { chat_id, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra });
  } catch (e) {
    console.error("telegram reply failed", (e as Error).message);
  }
}

export async function handleWebhook(request: Request, env: Env, kick: () => void): Promise<Response> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) return json({ error: "telegram_not_configured" }, 503);
  const got = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!timingSafeEqual(got, env.TELEGRAM_WEBHOOK_SECRET)) return json({ error: "forbidden" }, 403);

  let update: TgUpdate;
  try {
    update = (await request.json()) as TgUpdate;
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  try {
    if (update.callback_query) await onCallback(env, update.callback_query, kick);
    else if (update.message?.text) await onMessage(env, update, kick);
  } catch (e) {
    // Always answer 200 so Telegram doesn't hammer us with retries for a bug on our side.
    console.error("telegram update failed", (e as Error).message);
  }
  return json({ ok: true });
}

async function onCallback(env: Env, cq: NonNullable<TgUpdate["callback_query"]>, kick: () => void) {
  const answer = (text: string, alert = false) =>
    tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text, show_alert: alert }).catch(() => {});
  const chatId = cq.message?.chat.id;
  if (!isAdmin(env, cq.from.id, chatId)) return void (await answer("Not allowed.", true));

  const m = /^st:(CC-[A-Z0-9]{6}):([a-z_]+)$/.exec(cq.data ?? "");
  if (!m || !isStatus(m[2])) return void (await answer("Unknown action."));
  const res = await changeStatus(env, m[1], m[2], `telegram:${cq.from.id}`);
  if (!res) return void (await answer("Order not found.", true));
  if (!res.changed) return void (await answer(`Already ${STATUS_LABEL[res.order.status]}.`));

  const notified = await enqueueCustomerStatus(env, res.order);
  if (notified) kick();
  await answer(`${STATUS_LABEL[res.order.status]}${notified ? " · customer notified on WhatsApp" : ""}`);
  if (cq.message) {
    await tg(env, "editMessageText", {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: renderOrder(res.order, "Order"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: orderKeyboard(res.order),
    }).catch((e) => console.error("edit failed", (e as Error).message));
  }
}

async function onMessage(env: Env, update: TgUpdate, kick: () => void) {
  const msg = update.message!;
  const text = (msg.text ?? "").trim();
  if (!text.startsWith("/")) return;

  // Telegram retries updates it thinks failed; record each update once so a /reply is never sent twice.
  const seen = await env.DB.prepare(
    `INSERT OR IGNORE INTO messages (channel, direction, kind, peer, body, status, external_id, created_at)
     VALUES ('telegram', 'in', 'command', ?, ?, 'received', ?, ?)`,
  )
    .bind(String(msg.chat.id), text.slice(0, 500), String(update.update_id), nowIso())
    .run();
  if (!seen.meta.changes) return;

  const [cmdRaw, ...args] = text.split(/\s+/);
  const cmd = cmdRaw.split("@")[0].toLowerCase();
  const chat = msg.chat.id;

  if (cmd === "/start" || cmd === "/help" || cmd === "/id") {
    return void (await say(env, chat, `${cmd === "/id" ? "" : HELP + "\n\n"}Chat id: <code>${chat}</code>\nYour user id: <code>${msg.from?.id ?? "?"}</code>`));
  }
  if (!isAdmin(env, msg.from?.id, chat)) return void (await say(env, chat, "Not allowed."));

  if (cmd === "/orders") {
    const filter = args[0] && isStatus(args[0]) ? args[0] : null;
    const rows = await listOrders(env, filter, 10);
    if (!rows.length) return void (await say(env, chat, filter ? `No ${STATUS_LABEL[filter].toLowerCase()} orders.` : "No orders yet."));
    const lines = rows.map(
      (o) => `<code>${o.reference}</code> · ${escapeHtml(orderSummary(o))} · ${STATUS_LABEL[o.status]} · ${escapeHtml(o.email)}`,
    );
    return void (await say(env, chat, lines.join("\n")));
  }

  const ref = REF_RE.exec(args[0] ?? "")?.[0]?.toUpperCase();

  if (cmd === "/order") {
    if (!ref) return void (await say(env, chat, "Usage: /order CC-XXXXXX"));
    const o = await findByRef(env, ref);
    if (!o) return void (await say(env, chat, `No order ${ref}.`));
    return void (await say(env, chat, renderOrder(o), { reply_markup: orderKeyboard(o) }));
  }

  if (cmd === "/status") {
    const to = args[1];
    if (!ref || !to || !isStatus(to)) return void (await say(env, chat, `Usage: /status CC-XXXXXX ${STATUSES.slice(1).join("|")}`));
    const res = await changeStatus(env, ref, to, `telegram:${msg.from?.id}`);
    if (!res) return void (await say(env, chat, `No order ${ref}.`));
    const notified = res.changed && (await enqueueCustomerStatus(env, res.order));
    if (notified) kick();
    return void (await say(env, chat, `${ref} is now <b>${STATUS_LABEL[res.order.status]}</b>${notified ? " (customer notified on WhatsApp)" : ""}.`));
  }

  if (cmd === "/reply") {
    const body = args.slice(1).join(" ").trim();
    if (!ref || !body) return void (await say(env, chat, "Usage: /reply CC-XXXXXX your message"));
    const o = await findByRef(env, ref);
    if (!o) return void (await say(env, chat, `No order ${ref}.`));
    if (!o.whatsapp) return void (await say(env, chat, `${ref} has no WhatsApp number. Email: ${escapeHtml(o.email)}`));
    await enqueue(env, { orderId: o.id, channel: "whatsapp", kind: "reply", peer: o.whatsapp, body: body.slice(0, 1000) });
    kick();
    return void (await say(env, chat, `📤 Sending to ${escapeHtml(o.whatsapp)}. You'll get an alert here if it can't be delivered.`));
  }

  await say(env, chat, "Unknown command. Try /help");
}
