// Registers the Telegram webhook and the bot's command menu.
//   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... SITE_URL=https://your-site.example node scripts/set-telegram-webhook.mjs
// The secret must match the TELEGRAM_WEBHOOK_SECRET stored in the Worker (1-256 chars: A-Z a-z 0-9 _ -).
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, SITE_URL: site } = process.env;
if (!token || !secret || !site) {
  console.error("Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and SITE_URL (https://...) first.");
  process.exit(1);
}
if (!/^https:\/\//.test(site)) {
  console.error("SITE_URL must start with https:// (Telegram only calls HTTPS webhooks).");
  process.exit(1);
}
const call = async (method, body) => {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
};
const url = `${site.replace(/\/+$/, "")}/api/telegram/webhook`;
await call("setWebhook", { url, secret_token: secret, allowed_updates: ["message", "callback_query"] });
await call("setMyCommands", {
  commands: [
    { command: "orders", description: "Latest orders" },
    { command: "order", description: "Show one order: /order CC-XXXXXX" },
    { command: "status", description: "Set status: /status CC-XXXXXX accepted" },
    { command: "reply", description: "WhatsApp the customer: /reply CC-XXXXXX text" },
    { command: "id", description: "Show this chat's id" },
  ],
});
const info = await call("getWebhookInfo");
console.log("Webhook set:", info.url);
if (info.last_error_message) console.log("Last delivery error:", info.last_error_message);
console.log("Pending updates:", info.pending_update_count);
