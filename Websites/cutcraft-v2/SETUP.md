# CutCraft: back-end setup

One Cloudflare Worker serves the website and the API. Orders go into a Cloudflare D1 database. Each new order is sent to your Telegram, and optionally to the customer on WhatsApp. You can change an order's status from Telegram, and the customer is told on WhatsApp.

```
Browser ──POST /api/orders──► Worker ──► D1 (orders, messages)
                                │
                                ├─► Telegram Bot API   (new order + status buttons)
                                └─► WhatsApp Cloud API (customer confirmation / updates)
Telegram ──► /api/telegram/webhook ─┐
WhatsApp ──► /api/whatsapp/webhook ─┴► Worker (status changes, replies, inbound messages)
Cron, every 5 minutes: retries notifications that failed
```

An order is saved before anything else happens. If Telegram or WhatsApp is down, the customer still gets a reference number and the notification is retried (5 attempts: 1 min, 5 min, 15 min, 1 h). If a message can never be delivered, you get an alert on Telegram.

You need: a Cloudflare account, Node 22 or newer, a Telegram account, and (for WhatsApp) a Meta developer account with a WhatsApp Business number. **Telegram works on its own; WhatsApp is optional.** Anything you leave unconfigured is skipped, so you can start with Telegram only.

---

## 1. Install and log in

```bash
npm install
npx wrangler login
```

## 2. Create the database

```bash
npx wrangler d1 create cutcraft
```

Copy the `database_id` it prints into `wrangler.jsonc` (replace `REPLACE_WITH_YOUR_D1_DATABASE_ID`). Then create the tables:

```bash
npm run db:migrate:remote
```

## 3. Make the Telegram bot

1. In Telegram, open **@BotFather**, send `/newbot`, and follow the prompts. Save the **bot token** it gives you.
2. Decide where orders should arrive: your own chat with the bot (press **Start** on it), or a group (add the bot to the group).
3. Invent a **webhook secret**: any random string of letters, digits, `_` or `-` (for example from `openssl rand -hex 24`). Telegram sends it with every update, so only Telegram can call the webhook.

You'll get your chat id and user id in step 7, once the site is live.

## 4. (Optional) Set up WhatsApp

In the [Meta for Developers](https://developers.facebook.com) dashboard:

1. **Create app** → type **Business** → add the **WhatsApp** product.
2. Under **WhatsApp → API Setup** note the **Phone number ID**. Meta gives you a test number first; it can only message numbers you add as recipients. For real customers, add your own business number.
3. **Access token.** The temporary token on that page expires in about 24 hours. For production, create a **System User** in Meta Business Settings, give it access to your app and WhatsApp account with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions, and generate a **non-expiring token**.
4. **App secret**: App settings → Basic → *App secret*. The Worker uses it to check that webhooks really come from Meta.
5. Invent a **verify token** (any string). You'll type the same string into Meta in step 8.

### Message templates (needed for real customers)

WhatsApp only allows free-form messages inside 24 hours after the customer last wrote to you. The order confirmation and status updates are business-initiated, so for real customers they must use **approved templates**. Without a template they only work for the test number or a customer who messaged you first, and otherwise fail with error 131047 (you get a Telegram alert).

In **WhatsApp Manager → Message templates**, create these (category *Utility*, language English US, and the names below, or use your own and set the matching variable):

| Name | Body text | Worker variable |
| --- | --- | --- |
| `order_confirmation` | `Hi! We received your CutCraft order {{1}} ({{2}}, total {{3}}). We'll follow up by email.` | `WA_TEMPLATE_ORDER_CONFIRMATION` |
| `status_update` | `Your CutCraft order {{1}} is now: {{2}}.` | `WA_TEMPLATE_STATUS_UPDATE` |
| `owner_alert` *(only if you want WhatsApp alerts to your own number)* | `New CutCraft order {{1}}: {{2}} from {{3}}.` | `WA_TEMPLATE_OWNER_ALERT` |

`{{1}}`, `{{2}}`, `{{3}}` must be in this order: reference, summary (for example "Premium × 3"), total (or email for the alert). Approval is usually quick but not instant. Meta's pricing for conversations and templates changes over time, so check their current pricing page before going live.

`/reply` messages from Telegram are free-form text, so they only reach customers inside their 24-hour window (for example right after they message you).

## 5. Store the secrets

Secrets are stored in Cloudflare, never in the repository. Run each line and paste the value when asked. Skip the WhatsApp ones if you're not using it yet.

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put IP_HASH_SALT                 # any long random string
# after step 7:
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_ADMIN_IDS           # comma-separated Telegram user ids

npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put WHATSAPP_APP_SECRET
npx wrangler secret put WHATSAPP_VERIFY_TOKEN
npx wrangler secret put WHATSAPP_OWNER_NUMBER        # optional: your number, +countrycode...
npx wrangler secret put WA_TEMPLATE_ORDER_CONFIRMATION   # optional until you have templates
npx wrangler secret put WA_TEMPLATE_STATUS_UPDATE
npx wrangler secret put WA_TEMPLATE_OWNER_ALERT
```

`TELEGRAM_ADMIN_IDS` decides who can press the status buttons and run commands. If you leave it empty, anyone in the chat that matches `TELEGRAM_CHAT_ID` is trusted, which is fine for a private chat and risky for a large group.

The Graph API version and template language are plain settings in `wrangler.jsonc` (`WHATSAPP_API_VERSION`, `WA_TEMPLATE_LANG`). Use the version your Meta app dashboard shows.

## 6. Deploy

```bash
npm run deploy
```

This type-checks, builds the site and deploys the Worker. Wrangler prints your address, like `https://cutcraft.<your-subdomain>.workers.dev`. To use your own domain, add it in the Cloudflare dashboard under **Workers & Pages → cutcraft → Settings → Domains & Routes**.

Check it: open `https://<your-site>/api/health`. You should see `{"ok":true,"db":true,"telegram":...,"whatsapp":...}`. `telegram` and `whatsapp` show `true` once their secrets are set.

## 7. Connect Telegram

Register the webhook (use the same token and secret as in step 5):

```bash
TELEGRAM_BOT_TOKEN=123:abc TELEGRAM_WEBHOOK_SECRET=yoursecret SITE_URL=https://your-site npm run telegram:webhook
```

Then message the bot (or the group it's in) `/id`. It replies with the **chat id** and your **user id**. Store them:

```bash
npx wrangler secret put TELEGRAM_CHAT_ID        # the chat id, a group's id starts with -
npx wrangler secret put TELEGRAM_ADMIN_IDS      # your user id (add teammates with commas)
```

## 8. Connect WhatsApp

In the Meta dashboard under **WhatsApp → Configuration → Webhook**:

- **Callback URL:** `https://<your-site>/api/whatsapp/webhook`
- **Verify token:** the string you chose in step 4

Press **Verify and save**, then subscribe to the **messages** field. Customer replies then show up in your Telegram, and delivery failures are reported there.

## 9. Test it end to end

1. Place a test order on the site, with your own WhatsApp number (include `+` and the country code).
2. Telegram shows the order with status buttons. WhatsApp receives the confirmation (the test number only reaches recipients you added in Meta).
3. Press **Accept**. The message updates in place and the customer gets a WhatsApp update.
4. Reply from your phone to the WhatsApp message. It appears in Telegram with a `/reply CC-XXXXXX` hint.

---

## Telegram commands

| Command | What it does |
| --- | --- |
| `/orders [status]` | Latest 10 orders, optionally only `new`, `accepted`, `in_progress`, `delivered` or `cancelled` |
| `/order CC-XXXXXX` | One order, with status buttons |
| `/status CC-XXXXXX accepted` | Change status. Accepted, delivered and cancelled also notify the customer on WhatsApp; in progress does not |
| `/reply CC-XXXXXX your message` | Send the customer a WhatsApp message (inside their 24-hour window) |
| `/id` | Show chat and user id (works for anyone) |

## Run it locally

```bash
cp .dev.vars.example .dev.vars        # fill in only what you want to test
npm run db:migrate:local
npm run build                         # wrangler serves dist/ so it must exist once
npm run cf:dev                        # API on http://127.0.0.1:8787
npm run dev                           # site on http://localhost:5173, proxies /api to the Worker
```

Telegram and Meta can't reach `localhost`, so test webhooks against the deployed site, or expose the local Worker with a tunnel.

```bash
npm run test:worker                   # 52 back-end tests, no network needed
```

## Day to day

```bash
npx wrangler tail                                                           # live logs
npx wrangler d1 execute cutcraft --remote --command "SELECT reference, plan, quantity, total_cents, status, email, created_at FROM orders ORDER BY created_at DESC LIMIT 20"
npx wrangler d1 execute cutcraft --remote --command "SELECT id, channel, kind, status, attempts, last_error FROM messages WHERE status IN ('failed','dead') ORDER BY id DESC"
```

- **Prices** are set on the server in `worker/pricing.ts`. The website's totals are display-only. `npm run test:worker` fails if the two files disagree, so change both together.
- **Privacy:** IP addresses are stored only as salted hashes and, with the user agent, are deleted after 30 days. Customer emails, WhatsApp numbers and notes stay in your D1 database.
- **Rate limit:** 20 orders per hour per IP. A hidden form field catches simple bots.
- **Rotating a secret:** run `wrangler secret put NAME` again.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Order form says it couldn't save | `/api/health` isn't `ok`, or D1 isn't set up: check `database_id` and that you ran `npm run db:migrate:remote` |
| Order saved but nothing in Telegram | `TELEGRAM_CHAT_ID` missing or wrong, or the bot was never started or added to the chat. Check the `messages` table `last_error` |
| Telegram buttons do nothing | Your user id isn't in `TELEGRAM_ADMIN_IDS` (the bot says "Not allowed"), or the webhook isn't registered (rerun `npm run telegram:webhook` and read "Last delivery error") |
| Meta won't verify the webhook | The verify token differs from `WHATSAPP_VERIFY_TOKEN`, or the Worker isn't deployed yet |
| WhatsApp confirmations fail with 131047 | Outside the 24-hour window you need an approved template: set the `WA_TEMPLATE_*` variables |
| WhatsApp 190 or 401 errors | Expired access token: create a permanent System User token |
| Inbound WhatsApp messages never arrive in Telegram | The `messages` webhook field isn't subscribed, or `WHATSAPP_APP_SECRET` is wrong (signature check fails with 403) |

## What has and hasn't been verified

Checked locally: 52 automated back-end tests (order creation, price tampering, idempotent retries and parallel duplicates, rate limiting, honeypot, notification outages with retry and give-up, Telegram secret/admin checks/buttons/commands, WhatsApp handshake/signatures/inbound/receipts) using a SQLite stand-in for D1 and simulated Telegram and Meta servers, plus 136 browser checks of the site in both themes.

**Not yet checked:** anything against real Cloudflare, Telegram or Meta. The first deploy is where API versions, template approval and token permissions get tested, so work through step 9 before you take real orders.
