import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fakeCtx, makeEnv, mockFetch, rows, run, seedOrder, waInbound, waReq, waStatus } from "./helpers.ts";

let net: ReturnType<typeof mockFetch>;
beforeEach(() => void (net = mockFetch()));
afterEach(() => net.restore());

const post = async (env: any, payload: unknown, secret?: string, sign = true) => {
  const ctx = fakeCtx();
  const res = await run(env, ctx, waReq(payload, secret, sign));
  await ctx.flush();
  return res;
};

describe("subscription handshake", () => {
  const get = (env: any, q: string) => run(env, fakeCtx(), new Request(`https://site.test/api/whatsapp/webhook?${q}`));
  test("echoes the challenge for the right verify token", async () => {
    const res = await get(makeEnv(), "hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345");
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "12345");
  });
  test("403 for a wrong token or mode", async () => {
    assert.equal((await get(makeEnv(), "hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1")).status, 403);
    assert.equal((await get(makeEnv(), "hub.mode=unsubscribe&hub.verify_token=verify-me&hub.challenge=1")).status, 403);
    assert.equal((await get(makeEnv({ WHATSAPP_VERIFY_TOKEN: undefined }), "hub.mode=subscribe&hub.verify_token=&hub.challenge=1")).status, 403);
  });
});

describe("signature", () => {
  test("rejects unsigned and wrongly signed payloads without side effects", async () => {
    const env = makeEnv();
    const p = waInbound("251911234567", "hi");
    assert.equal((await post(env, p, undefined, false)).status, 403);
    assert.equal((await post(env, p, "other-secret")).status, 403);
    assert.equal(rows(env, "SELECT * FROM messages").length, 0);
  });
  test("accepts a correct signature over the exact raw body", async () => {
    assert.equal((await post(makeEnv(), waInbound("251911234567", "hi"))).status, 200);
  });
  test("503 when the app secret isn't set", async () => {
    assert.equal((await post(makeEnv({ WHATSAPP_APP_SECRET: undefined }), {})).status, 503);
  });
});

describe("inbound messages", () => {
  test("customer reply is stored and forwarded to Telegram with a /reply hint", async () => {
    const env = makeEnv();
    const o = await seedOrder(env);
    net.calls.length = 0;
    await post(env, waInbound("251911234567", "Can you make it 30 seconds?", "wamid.A1"));
    const [m] = rows(env, "SELECT * FROM messages WHERE direction='in'");
    assert.equal(m.order_id, o.id);
    assert.equal(m.peer, "+251911234567");
    const tg = net.of("telegram", "sendMessage");
    assert.equal(tg.length, 1);
    assert.match(tg[0].body.text, /Can you make it 30 seconds\?/);
    assert.match(tg[0].body.text, new RegExp(`/reply ${o.reference}`));
  });
  test("an order reference in the text wins over the latest order for that number", async () => {
    const env = makeEnv();
    const a = await seedOrder(env);
    await seedOrder(env);
    await post(env, waInbound("251911234567", `about ${a.reference.toLowerCase()} please`));
    assert.equal(rows(env, "SELECT order_id FROM messages WHERE direction='in'")[0].order_id, a.id);
  });
  test("Meta retrying the same delivery is processed once", async () => {
    const env = makeEnv();
    await seedOrder(env);
    net.calls.length = 0;
    const p = waInbound("251911234567", "hello", "wamid.DUP");
    await post(env, p);
    await post(env, p);
    assert.equal(rows(env, "SELECT * FROM messages WHERE direction='in'").length, 1);
    assert.equal(net.of("telegram", "sendMessage").length, 1);
  });
  test("unknown sender with no order is still forwarded", async () => {
    const env = makeEnv();
    await post(env, waInbound("14155550123", "hi, is this CutCraft?"));
    const tg = net.of("telegram", "sendMessage");
    assert.equal(tg.length, 1);
    assert.doesNotMatch(tg[0].body.text, /\/reply/);
  });
  test("media messages are summarised, not dropped", async () => {
    const env = makeEnv();
    const p = waInbound("14155550123", "");
    (p.entry[0].changes[0].value.messages[0] as any) = { id: "wamid.IMG", from: "14155550123", type: "image", image: { caption: "my logo" } };
    await post(env, p);
    assert.match(net.of("telegram", "sendMessage")[0].body.text, /image: my logo/);
  });
});

describe("delivery receipts", () => {
  const sentId = async (env: any) => {
    const ctx = fakeCtx();
    await seedOrder(env, {}, null, true);
    const { processOutbox } = await import("../worker/outbox.ts");
    await processOutbox(env);
    await ctx.flush();
    return rows(env, "SELECT external_id FROM messages WHERE channel='whatsapp'")[0].external_id as string;
  };
  test("statuses move forward only", async () => {
    const env = makeEnv();
    const id = await sentId(env);
    const st = () => rows(env, "SELECT status FROM messages WHERE external_id = ?", id)[0].status;
    await post(env, waStatus(id, "delivered"));
    assert.equal(st(), "delivered");
    await post(env, waStatus(id, "read"));
    assert.equal(st(), "read");
    await post(env, waStatus(id, "delivered")); // out-of-order receipt
    assert.equal(st(), "read");
    await post(env, waStatus("wamid.unknown", "read")); // not ours
  });
  test("a failed receipt alerts the owner once and is never auto-resent", async () => {
    const env = makeEnv();
    const id = await sentId(env);
    net.calls.length = 0;
    await post(env, waStatus(id, "failed", [{ code: 131047, message: "Re-engagement message" }]));
    const alerts = net.of("telegram", "sendMessage");
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].body.text, /failed/);
    assert.match(alerts[0].body.text, /24-hour/);
    // cron later: the message must not be sent again
    env.DB.raw.prepare("UPDATE messages SET next_attempt_at = ?").run(new Date(Date.now() - 1000).toISOString());
    const { default: w } = await import("../worker/index.ts");
    const ctx = fakeCtx();
    await w.scheduled({} as never, env, ctx as never);
    await ctx.flush();
    assert.equal(net.of("whatsapp").length, 0);
    assert.equal(rows(env, "SELECT status FROM messages WHERE external_id = ?", id)[0].status, "undelivered");
  });
});

describe("outbound WhatsApp format", () => {
  test("uses free-form text without templates, and approved templates when configured", async () => {
    const env = makeEnv();
    await seedOrder(env, {}, null, true);
    assert.equal(net.of("whatsapp").length, 0); // direct seeding doesn't send
    const { processOutbox } = await import("../worker/outbox.ts");
    await processOutbox(env);
    const text = net.of("whatsapp")[0];
    assert.equal(text.url, "https://graph.facebook.com/v23.0/555/messages");
    assert.equal(text.headers.authorization, "Bearer wa-token");
    assert.equal(text.body.type, "text");

    net.calls.length = 0;
    const env2 = makeEnv({ WA_TEMPLATE_ORDER_CONFIRMATION: "order_confirmation", WA_TEMPLATE_LANG: "en_US", WHATSAPP_OWNER_NUMBER: "+251900000000", WA_TEMPLATE_OWNER_ALERT: "owner_alert" });
    const o = await seedOrder(env2, { notes: "line one\nline two" }, null, true);
    await processOutbox(env2);
    const conf = net.of("whatsapp").find((c) => c.body.template?.name === "order_confirmation")!;
    assert.equal(conf.body.type, "template");
    assert.deepEqual(conf.body.template.components[0].parameters.map((p: any) => p.text), [o.reference, "Premium × 3", "$45"]);
    const owner = net.of("whatsapp").find((c) => c.body.to === "251900000000")!;
    assert.equal(owner.body.template.name, "owner_alert");
  });
  test("template params never contain newlines", async () => {
    const env = makeEnv({ WA_TEMPLATE_ORDER_CONFIRMATION: "order_confirmation" });
    await seedOrder(env, {}, null, true);
    const { processOutbox } = await import("../worker/outbox.ts");
    await processOutbox(env);
    for (const p of net.of("whatsapp")[0].body.template.components[0].parameters) assert.doesNotMatch(p.text, /[\n\t]/);
  });
  test("rate-limit errors retry; policy errors are permanent", async () => {
    net.restore();
    let code = 130429;
    net = mockFetch((c) => (c.service === "whatsapp" ? Response.json({ error: { code, message: "x" } }, { status: 400 }) : undefined));
    const env = makeEnv({ TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_CHAT_ID: undefined });
    await seedOrder(env, {}, null, true);
    const { processOutbox } = await import("../worker/outbox.ts");
    await processOutbox(env);
    assert.equal(rows(env, "SELECT status FROM messages")[0].status, "failed");
    code = 131026; // undeliverable number
    env.DB.raw.prepare("UPDATE messages SET next_attempt_at = ?").run(new Date(Date.now() - 1000).toISOString());
    await processOutbox(env);
    assert.equal(rows(env, "SELECT status FROM messages")[0].status, "dead");
  });
});
