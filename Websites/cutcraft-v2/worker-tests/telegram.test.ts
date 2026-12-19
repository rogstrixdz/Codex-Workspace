import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fakeCtx, makeEnv, mockFetch, rows, run, seedOrder, tgButton, tgText, tgUpdate } from "./helpers.ts";

let net: ReturnType<typeof mockFetch>;
beforeEach(() => void (net = mockFetch()));
afterEach(() => net.restore());

const send = async (env: any, update: unknown, secret?: string) => {
  const ctx = fakeCtx();
  const res = await run(env, ctx, tgUpdate(env, update, secret ?? env.TELEGRAM_WEBHOOK_SECRET));
  await ctx.flush();
  return res;
};
const replies = () => net.of("telegram", "sendMessage").map((c) => c.body.text as string);

describe("telegram webhook auth", () => {
  test("rejects missing or wrong secret and does nothing", async () => {
    const env = makeEnv();
    assert.equal((await send(env, tgText("/orders"), "")).status, 403);
    assert.equal((await send(env, tgText("/orders"), "wrong")).status, 403);
    assert.equal(net.calls.length, 0);
  });
  test("503 when not configured", async () => {
    const env = makeEnv({ TELEGRAM_WEBHOOK_SECRET: undefined });
    assert.equal((await send(env, tgText("/orders"), "x")).status, 503);
  });
  test("malformed body is 400", async () => {
    const env = makeEnv();
    const res = await run(env, fakeCtx(), new Request("https://site.test/api/telegram/webhook", {
      method: "POST", headers: { "x-telegram-bot-api-secret-token": "tgsecret" }, body: "{oops",
    }));
    assert.equal(res.status, 400);
  });
});

describe("telegram commands", () => {
  test("/id works for anyone and shows ids", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "1" });
    await send(env, tgText("/id", 999, 555));
    assert.match(replies()[0], /Chat id: <code>555<\/code>/);
    assert.match(replies()[0], /999/);
  });
  test("non-admins can't read orders", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "1" });
    await seedOrder(env);
    await send(env, tgText("/orders", 2));
    assert.deepEqual(replies(), ["Not allowed."]);
  });
  test("without an admin list, anyone in the configured team chat is trusted; outsiders are not", async () => {
    const env = makeEnv();
    await seedOrder(env);
    await send(env, tgText("/orders", 5, -100123));
    assert.match(replies()[0], /CC-/);
    net.calls.length = 0;
    await send(env, tgText("/orders", 5, 777));
    assert.deepEqual(replies(), ["Not allowed."]);
  });
  test("/orders lists and filters; /order shows buttons", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    await send(env, tgText("/orders"));
    assert.match(replies()[0], new RegExp(o.reference));
    await send(env, tgText("/orders delivered"));
    assert.match(replies()[1], /No delivered orders/);
    await send(env, tgText(`/order ${o.reference.toLowerCase()}`));
    const last = net.of("telegram", "sendMessage").at(-1)!;
    assert.match(last.body.text, new RegExp(o.reference));
    assert.ok(last.body.reply_markup.inline_keyboard.flat().some((b: any) => b.callback_data === `st:${o.reference}:accepted`));
    await send(env, tgText("/order CC-AAAAAA"));
    assert.match(replies().at(-1)!, /No order CC-AAAAAA/);
  });
  test("/status changes status, logs the actor, and notifies the customer on WhatsApp", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    await send(env, tgText(`/status ${o.reference} accepted`));
    assert.equal(rows(env, "SELECT status FROM orders")[0].status, "accepted");
    assert.deepEqual(rows(env, "SELECT from_status, to_status, actor FROM status_events ORDER BY id").at(-1), { from_status: "new", to_status: "accepted", actor: "telegram:42" });
    const wa = net.of("whatsapp");
    assert.equal(wa.length, 1);
    assert.equal(wa[0].body.to, "251911234567");
    assert.match(wa[0].body.text.body, /Accepted/);
    assert.match(replies().at(-1)!, /customer notified/);
    // in_progress is internal: no customer message
    await send(env, tgText(`/status ${o.reference} in_progress`));
    assert.equal(net.of("whatsapp").length, 1);
  });
  test("/status with bad input shows usage", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    await send(env, tgText(`/status ${o.reference} banana`));
    assert.match(replies()[0], /Usage: \/status/);
    assert.equal(rows(env, "SELECT status FROM orders")[0].status, "new");
  });
  test("/reply queues a WhatsApp text, and Telegram retrying the same update doesn't send twice", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    const update = tgText(`/reply ${o.reference} Your clip is ready <3`);
    await send(env, update);
    await send(env, update); // same update_id, as Telegram does on a timeout
    const wa = net.of("whatsapp");
    assert.equal(wa.length, 1);
    assert.equal(wa[0].body.type, "text");
    assert.equal(wa[0].body.text.body, "Your clip is ready <3");
    assert.equal(rows(env, "SELECT * FROM messages WHERE kind='reply'").length, 1);
  });
  test("/reply for an order with no WhatsApp number points to email", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env, { whatsapp: "" });
    await send(env, tgText(`/reply ${o.reference} hello`));
    assert.match(replies()[0], /no WhatsApp number/);
    assert.equal(net.of("whatsapp").length, 0);
  });
  test("unknown command and plain chatter", async () => {
    const env = makeEnv();
    await send(env, tgText("/dance"));
    assert.match(replies()[0], /Unknown command/);
    net.calls.length = 0;
    await send(env, tgText("hello there"));
    assert.equal(net.calls.length, 0);
  });
  test("HTML in customer data is escaped in bot messages", async () => {
    const env = makeEnv();
    const o = await seedOrder(env, { notes: "<b>bold</b> & <script>" });
    await send(env, tgText(`/order ${o.reference}`));
    assert.doesNotMatch(replies()[0], /<script>/);
    assert.match(replies()[0], /&lt;script&gt;/);
  });
});

describe("telegram inline buttons", () => {
  test("admin tap updates status, edits the message, answers the callback", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    await send(env, tgButton(`st:${o.reference}:delivered`));
    assert.equal(rows(env, "SELECT status FROM orders")[0].status, "delivered");
    const edit = net.of("telegram", "editMessageText")[0];
    assert.match(edit.body.text, /Delivered/);
    assert.equal(edit.body.message_id, 77);
    assert.ok(!edit.body.reply_markup.inline_keyboard.flat().some((b: any) => b.callback_data.endsWith(":delivered")));
    assert.match(net.of("telegram", "answerCallbackQuery")[0].body.text, /Delivered/);
    assert.equal(net.of("whatsapp").length, 1);
  });
  test("tapping the same status twice is a no-op", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    await send(env, tgButton(`st:${o.reference}:accepted`));
    await send(env, tgButton(`st:${o.reference}:accepted`));
    assert.equal(net.of("whatsapp").length, 1);
    assert.equal(rows(env, "SELECT * FROM status_events").length, 2);
    assert.match(net.of("telegram", "answerCallbackQuery")[1].body.text, /Already/);
  });
  test("non-admin tap is refused and changes nothing", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    const o = await seedOrder(env);
    await send(env, tgButton(`st:${o.reference}:cancelled`, 7));
    assert.equal(rows(env, "SELECT status FROM orders")[0].status, "new");
    assert.equal(net.of("telegram", "answerCallbackQuery")[0].body.show_alert, true);
  });
  test("garbage callback data is ignored safely", async () => {
    const env = makeEnv({ TELEGRAM_ADMIN_IDS: "42" });
    await seedOrder(env);
    for (const data of ["x", "st:CC-ZZZZZZ:accepted", "st:CC-AAAAAA:exploded", "st:';DROP TABLE orders;--:new"]) {
      assert.equal((await send(env, tgButton(data))).status, 200);
    }
    assert.equal(rows(env, "SELECT * FROM orders").length, 1);
  });
});
