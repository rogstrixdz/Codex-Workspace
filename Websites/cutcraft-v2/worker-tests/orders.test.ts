import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";
import { UNIT_PRICE_CENTS } from "../worker/pricing.ts";
import { bareEnv, fakeCtx, good, makeEnv, mockFetch, orderReq, rows, run } from "./helpers.ts";

let net: ReturnType<typeof mockFetch>;
beforeEach(() => void (net = mockFetch()));
afterEach(() => net.restore());

describe("pricing parity", () => {
  test("worker prices match the website's tier prices", () => {
    const src = readFileSync(new URL("../src/data/content.ts", import.meta.url), "utf8");
    for (const [id, cents] of Object.entries(UNIT_PRICE_CENTS)) {
      const block = src.slice(src.indexOf(`id: "${id}"`));
      const m = /price:\s*(\d+)/.exec(block);
      assert.ok(m, `no price found for ${id}`);
      assert.equal(Number(m![1]) * 100, cents, id);
    }
  });
});

describe("POST /api/orders", () => {
  test("happy path: server computes the total and stores everything atomically", async () => {
    const env = makeEnv();
    const ctx = fakeCtx();
    const res = await run(env, ctx, orderReq({ ...good(), total: 1, total_cents: 1, unit_price_cents: 1 }));
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.match(body.reference, /^CC-[A-HJKMNP-Z2-9]{6}$/);
    assert.equal(body.duplicate, false);
    const [o] = rows(env, "SELECT * FROM orders");
    assert.equal(o.total_cents, 4500); // 3 x $15, client-sent totals ignored
    assert.equal(o.unit_price_cents, 1500);
    assert.equal(o.email, "host@podcast.com");
    assert.equal(o.whatsapp, "+251911234567");
    assert.equal(o.status, "new");
    assert.equal(rows(env, "SELECT * FROM status_events").length, 1);
    await ctx.flush();
    const sent = rows(env, "SELECT channel, kind, status FROM messages ORDER BY id");
    assert.deepEqual(sent, [
      { channel: "telegram", kind: "owner_new_order", status: "sent" },
      { channel: "whatsapp", kind: "customer_confirmation", status: "sent" },
    ]);
    const tg = net.of("telegram", "sendMessage")[0];
    assert.equal(tg.body.chat_id, "-100123");
    assert.match(tg.body.text, /Premium × 3 — \$45/);
    assert.ok(tg.body.reply_markup.inline_keyboard.length);
  });

  test("custom quote has no price and needs real notes", async () => {
    const env = makeEnv();
    const bad = await run(env, fakeCtx(), orderReq({ plan: "custom", email: "a@b.co", notes: "short" }));
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).fields.notes);
    const ok = await run(env, fakeCtx(), orderReq({ plan: "custom", email: "a@b.co", notes: "A twelve episode documentary podcast series" }));
    assert.equal(ok.status, 201);
    const [o] = rows(env, "SELECT * FROM orders");
    assert.equal(o.total_cents, null);
  });

  test("tampering and bad input are rejected with field errors", async () => {
    const env = makeEnv();
    for (const [over, field] of [
      [{ plan: "free" }, "plan"],
      [{ quantity: 0 }, "quantity"],
      [{ quantity: 21 }, "quantity"],
      [{ quantity: 2.5 }, "quantity"],
      [{ quantity: "3" }, "quantity"],
      [{ email: "nope" }, "email"],
      [{ footageUrl: "javascript:alert(1)" }, "footageUrl"],
      [{ whatsapp: "0911234567" }, "whatsapp"],
      [{ notes: "x".repeat(2001) }, "notes"],
    ] as const) {
      const res = await run(env, fakeCtx(), orderReq(good(over)));
      assert.equal(res.status, 400, JSON.stringify(over));
      const b = await res.json();
      assert.equal(b.error, "validation");
      assert.ok(b.fields[field], `${field} in ${JSON.stringify(b)}`);
    }
    assert.equal(rows(env, "SELECT * FROM orders").length, 0);
  });

  test("transport-level rejections", async () => {
    const env = makeEnv();
    const c = fakeCtx();
    const noKey = new Request("https://site.test/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal((await run(env, c, noKey)).status, 400);
    assert.equal((await run(env, c, orderReq(good(), "short"))).status, 400);
    const text = new Request("https://site.test/api/orders", { method: "POST", headers: { "content-type": "text/plain", "idempotency-key": "abcdefgh12" }, body: "x" });
    assert.equal((await run(env, c, text)).status, 415);
    assert.equal((await (await run(env, c, orderReq("{not json"))).json()).error, "invalid_json");
    assert.equal((await run(env, c, orderReq(good({ notes: "x".repeat(20_000) })))).status, 413);
    const get = await run(env, c, new Request("https://site.test/api/orders"));
    assert.equal(get.status, 405);
    assert.equal(get.headers.get("allow"), "POST");
  });

  test("honeypot: bots get rejected and nothing is stored", async () => {
    const env = makeEnv();
    const res = await run(env, fakeCtx(), orderReq(good({ hp_contact: "http://spam" })));
    assert.equal(res.status, 400);
    assert.equal(rows(env, "SELECT * FROM orders").length, 0);
  });

  test("idempotent retry returns the same order without a second notification", async () => {
    const env = makeEnv();
    const ctx = fakeCtx();
    const key = "retry-key-0001";
    const a = await run(env, ctx, orderReq(good(), key));
    await ctx.flush();
    const b = await run(env, ctx, orderReq(good(), key));
    await ctx.flush();
    assert.equal(a.status, 201);
    assert.equal(b.status, 200);
    const [ja, jb] = [await a.json(), await b.json()];
    assert.equal(ja.reference, jb.reference);
    assert.equal(jb.duplicate, true);
    assert.equal(rows(env, "SELECT * FROM orders").length, 1);
    assert.equal(net.of("telegram", "sendMessage").length, 1);
    assert.equal(net.of("whatsapp").length, 1);
  });

  test("same key with a different body is a conflict, not a silent overwrite", async () => {
    const env = makeEnv();
    const key = "reuse-key-0001";
    await run(env, fakeCtx(), orderReq(good(), key));
    const res = await run(env, fakeCtx(), orderReq(good({ quantity: 9 }), key));
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, "idempotency_key_reused");
    assert.equal(rows(env, "SELECT quantity FROM orders")[0].quantity, 3);
  });

  test("parallel requests with one key create exactly one order", async () => {
    const env = makeEnv();
    const key = "parallel-key-01";
    const results = await Promise.all(Array.from({ length: 6 }, () => run(env, fakeCtx(), orderReq(good(), key))));
    const statuses = results.map((r) => r.status).sort();
    assert.equal(rows(env, "SELECT * FROM orders").length, 1);
    assert.ok(statuses.every((s) => s === 201 || s === 200), statuses.join());
    assert.equal(statuses.filter((s) => s === 201).length, 1);
    const refs = new Set((await Promise.all(results.map((r) => r.json()))).map((j) => j.reference));
    assert.equal(refs.size, 1);
  });

  test("per-IP rate limit", async () => {
    const env = makeEnv();
    const h = { "cf-connecting-ip": "203.0.113.9" };
    for (let i = 0; i < 20; i++) {
      assert.equal((await run(env, fakeCtx(), orderReq(good(), `rl-key-${i}-xxxx`, h))).status, 201);
    }
    const res = await run(env, fakeCtx(), orderReq(good(), "rl-key-over-xxx", h));
    assert.equal(res.status, 429);
    // a different IP is unaffected
    assert.equal((await run(env, fakeCtx(), orderReq(good(), "rl-key-other-x", { "cf-connecting-ip": "203.0.113.10" }))).status, 201);
    // raw IP is never stored
    assert.ok(rows(env, "SELECT ip_hash FROM orders").every((r) => r.ip_hash && !r.ip_hash.includes("203.0.113")));
  });

  test("works with nothing configured: order stored, no outbound calls", async () => {
    const env = bareEnv();
    const ctx = fakeCtx();
    const res = await run(env, ctx, orderReq(good()));
    await ctx.flush();
    assert.equal(res.status, 201);
    assert.equal(rows(env, "SELECT * FROM messages").length, 0);
    assert.equal(net.calls.length, 0);
  });
});

describe("notification failures never lose an order", () => {
  test("Telegram outage: order is saved, response is 201, cron retries later", async () => {
    net.restore();
    let down = true;
    net = mockFetch((c) => (c.service === "telegram" && down ? new Response("bad gateway", { status: 502 }) : undefined));
    const env = makeEnv({ WHATSAPP_ACCESS_TOKEN: undefined });
    const ctx = fakeCtx();
    const res = await run(env, ctx, orderReq(good()));
    await ctx.flush();
    assert.equal(res.status, 201);
    let [m] = rows(env, "SELECT * FROM messages");
    assert.equal(m.status, "failed");
    assert.equal(m.attempts, 1);
    assert.match(m.last_error, /telegram sendMessage 502/);
    assert.ok(m.next_attempt_at > new Date().toISOString(), "backs off");

    // Too early: the cron does nothing.
    const { default: w } = await import("../worker/index.ts");
    await w.scheduled({} as never, env, ctx as never);
    await ctx.flush();
    assert.equal(rows(env, "SELECT attempts FROM messages")[0].attempts, 1);

    // After the backoff window and with Telegram back, the cron delivers it.
    env.DB.raw.prepare("UPDATE messages SET next_attempt_at = ?").run(new Date(Date.now() - 1000).toISOString());
    down = false;
    await w.scheduled({} as never, env, ctx as never);
    await ctx.flush();
    [m] = rows(env, "SELECT * FROM messages");
    assert.equal(m.status, "sent");
    assert.equal(m.attempts, 2);
    assert.ok(m.external_id);
  });

  test("permanent Telegram error (bad chat) goes straight to dead without retry storms", async () => {
    net.restore();
    net = mockFetch((c) => (c.service === "telegram" ? Response.json({ ok: false, error_code: 400, description: "chat not found" }, { status: 400 }) : undefined));
    const env = makeEnv({ WHATSAPP_ACCESS_TOKEN: undefined });
    const ctx = fakeCtx();
    assert.equal((await run(env, ctx, orderReq(good()))).status, 201);
    await ctx.flush();
    const [m] = rows(env, "SELECT * FROM messages");
    assert.equal(m.status, "dead");
    assert.match(m.last_error, /chat not found/);
  });

  test("gives up after 5 transient failures", async () => {
    net.restore();
    net = mockFetch((c) => (c.service === "telegram" ? new Response("x", { status: 503 }) : undefined));
    const env = makeEnv({ WHATSAPP_ACCESS_TOKEN: undefined });
    const ctx = fakeCtx();
    const { default: w } = await import("../worker/index.ts");
    await run(env, ctx, orderReq(good()));
    await ctx.flush();
    for (let i = 0; i < 6; i++) {
      env.DB.raw.prepare("UPDATE messages SET next_attempt_at = ? WHERE status != 'dead'").run(new Date(Date.now() - 1000).toISOString());
      await w.scheduled({} as never, env, ctx as never);
      await ctx.flush();
    }
    const [m] = rows(env, "SELECT * FROM messages");
    assert.equal(m.status, "dead");
    assert.equal(m.attempts, 5);
    assert.equal(net.of("telegram", "sendMessage").length, 5);
  });

  test("dead WhatsApp message alerts the owner on Telegram with the 24h hint", async () => {
    net.restore();
    net = mockFetch((c) =>
      c.service === "whatsapp" ? Response.json({ error: { code: 131047, message: "Re-engagement message" } }, { status: 400 }) : undefined,
    );
    const env = makeEnv();
    const ctx = fakeCtx();
    assert.equal((await run(env, ctx, orderReq(good()))).status, 201);
    await ctx.flush();
    const wa = rows(env, "SELECT * FROM messages WHERE channel='whatsapp'")[0];
    assert.equal(wa.status, "dead");
    // the alert is queued and delivered by the same drain
    const { processOutbox } = await import("../worker/outbox.ts");
    await processOutbox(env);
    const alert = net.of("telegram", "sendMessage").find((c) => /could not be delivered/.test(c.body.text));
    assert.ok(alert, "owner alerted");
    assert.match(alert!.body.text, /24-hour/);
  });

  test("two workers draining at once never double-send", async () => {
    const env = makeEnv({ WHATSAPP_ACCESS_TOKEN: undefined });
    const ctx = fakeCtx();
    await run(env, ctx, orderReq(good()));
    env.DB.raw.prepare("UPDATE messages SET status='pending', attempts=0, sent_at=NULL, next_attempt_at=?").run(new Date(Date.now() - 1000).toISOString());
    net.calls.length = 0;
    const { processOutbox } = await import("../worker/outbox.ts");
    await ctx.flush();
    net.calls.length = 0;
    env.DB.raw.prepare("UPDATE messages SET status='pending', attempts=0, next_attempt_at=?").run(new Date(Date.now() - 1000).toISOString());
    await Promise.all([processOutbox(env), processOutbox(env), processOutbox(env)]);
    assert.equal(net.of("telegram", "sendMessage").length, 1);
  });
});

describe("misc routes", () => {
  test("health reports what's configured", async () => {
    const full = await (await run(makeEnv(), fakeCtx(), new Request("https://site.test/api/health"))).json();
    assert.deepEqual(full, { ok: true, db: true, telegram: true, whatsapp: true });
    const bare = await (await run(bareEnv(), fakeCtx(), new Request("https://site.test/api/health"))).json();
    assert.deepEqual(bare, { ok: true, db: true, telegram: false, whatsapp: false });
  });
  test("unknown /api path is 404 JSON; other paths go to static assets", async () => {
    const env = makeEnv();
    (env as any).ASSETS = { fetch: async () => new Response("<html>spa</html>") };
    assert.equal((await run(env, fakeCtx(), new Request("https://site.test/api/nope"))).status, 404);
    assert.equal(await (await run(env, fakeCtx(), new Request("https://site.test/pricing"))).text(), "<html>spa</html>");
  });
  test("old IP hashes and user agents are purged after 30 days", async () => {
    const env = makeEnv();
    await run(env, fakeCtx(), orderReq(good(), "purge-key-0001", { "cf-connecting-ip": "1.2.3.4", "user-agent": "UA" }));
    env.DB.raw.prepare("UPDATE orders SET created_at = ?").run(new Date(Date.now() - 31 * 86400_000).toISOString());
    const { purgeOldMetadata } = await import("../worker/orders.ts");
    await purgeOldMetadata(env);
    const [o] = rows(env, "SELECT ip_hash, user_agent FROM orders");
    assert.deepEqual(o, { ip_hash: null, user_agent: null });
  });
});

describe("order references", () => {
  test("always CC- plus 6 readable characters, with every symbol reachable", async () => {
    const { randomRef, REF_RE } = await import("../worker/util.ts");
    const seen = new Set<string>();
    for (let i = 0; i < 20_000; i++) {
      const r = randomRef();
      assert.match(r, /^CC-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
      assert.ok(REF_RE.test(r));
      for (const ch of r.slice(3)) seen.add(ch);
    }
    assert.equal(seen.size, 31);
  });
});
