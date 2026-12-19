export type Plan = "standard" | "premium" | "ultra" | "custom";
export type Status = "new" | "accepted" | "in_progress" | "delivered" | "cancelled";

export const STATUSES: Status[] = ["new", "accepted", "in_progress", "delivered", "cancelled"];

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;

  // Telegram (secrets, except where noted)
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_CHAT_ID?: string; // chat/group that receives new orders (var or secret)
  TELEGRAM_ADMIN_IDS?: string; // comma-separated Telegram user ids allowed to run commands/buttons

  // WhatsApp Cloud API
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_OWNER_NUMBER?: string; // optional: also alert this number on WhatsApp
  WHATSAPP_API_VERSION?: string; // var, e.g. "v23.0": use the version shown in your Meta app
  WA_TEMPLATE_LANG?: string; // var, default "en_US"
  WA_TEMPLATE_ORDER_CONFIRMATION?: string; // approved template names (optional)
  WA_TEMPLATE_STATUS_UPDATE?: string;
  WA_TEMPLATE_OWNER_ALERT?: string;

  IP_HASH_SALT?: string;
}

export interface OrderRow {
  id: string;
  reference: string;
  idempotency_key: string;
  request_hash: string;
  plan: Plan;
  quantity: number;
  unit_price_cents: number | null;
  total_cents: number | null;
  currency: string;
  email: string;
  whatsapp: string | null;
  footage_url: string | null;
  notes: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
  ip_hash: string | null;
  user_agent: string | null;
}

export interface MessageRow {
  id: number;
  order_id: string | null;
  channel: "telegram" | "whatsapp";
  direction: "in" | "out";
  kind: string;
  peer: string | null;
  body: string | null;
  payload: string | null;
  status: string;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  external_id: string | null;
  created_at: string;
  sent_at: string | null;
}
