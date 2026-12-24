// Daily operations summary: low stock, overdue orders, today's installations, new enquiries.
// Protected by the x-cron-secret header (env CRON_SECRET). Uses the service role, so low_stock_products()
// (which needs a staff JWT) is replicated in TypeScript below.
// Sends via the Resend HTTP API when RESEND_API_KEY is set; otherwise returns the summary JSON.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (provided), CRON_SECRET (required),
//      RESEND_API_KEY, SUMMARY_EMAIL_TO, SUMMARY_EMAIL_FROM (optional, needed to send).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const PAGE = 1000;
// deno-lint-ignore no-explicit-any
async function fetchAll(build: (from: number, to: number) => any): Promise<any[]> {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Today in Asia/Kuala_Lumpur as [yyyy-mm-dd, dd/mm/yyyy]. */
function klToday(now = new Date()): { iso: string; dmy: string } {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(now);
  const [y, m, d] = iso.split("-");
  return { iso, dmy: `${d}/${m}/${y}` };
}

const fmtRM = (n: unknown) => `RM ${Number(n ?? 0).toFixed(2)}`;

// deno-lint-ignore no-explicit-any
async function buildSummary(db: any) {
  const today = klToday();
  const { data: settings } = await db.from("app_settings").select("*").eq("id", 1).maybeSingle();
  const overdueDays = Number(settings?.overdue_days ?? 14);
  const threshold = Number(settings?.low_stock_threshold ?? 5);

  // Low stock: same logic as low_stock_products() — products sold in the last 90 days whose total
  // available quantity is at or below the threshold.
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const items = await fetchAll((a, b) => db.from("order_items")
    .select("quantity, inventory:inventory_new!inventory_id(product_name), orders!inner(order_status, created_at)")
    .neq("orders.order_status", "Cancelled").gt("orders.created_at", since).range(a, b));
  const sold = new Map<string, number>();
  for (const it of items) {
    const inv = Array.isArray(it.inventory) ? it.inventory[0] : it.inventory;
    if (inv?.product_name) sold.set(inv.product_name, (sold.get(inv.product_name) ?? 0) + Number(it.quantity));
  }
  const stock = await fetchAll((a, b) => db.from("inventory_new").select("product_name, quantity").order("id").range(a, b));
  const avail = new Map<string, number>();
  for (const s of stock) avail.set(s.product_name, (avail.get(s.product_name) ?? 0) + Number(s.quantity));
  const lowStock = [...sold.entries()]
    .map(([product_name, sold_90d]) => ({ product_name, available: avail.get(product_name) ?? 0, sold_90d }))
    .filter((p) => p.available <= threshold)
    .sort((x, y) => x.available - y.available || y.sold_90d - x.sold_90d);

  // Orders: overdue + today's installations.
  const orders = await fetchAll((a, b) => db.from("orders")
    .select("id, customer_name, car_model, order_date, installation_time, order_status, payment_clear, balance_rm, due_date, created_at")
    .order("id").range(a, b));
  const todayStart = new Date(`${today.iso}T00:00:00+08:00`);
  const overdue = orders.filter((o) => {
    if (o.order_status === "Completed" || o.order_status === "Cancelled") return false;
    if (o.due_date) return o.due_date < today.iso;
    if (o.payment_clear) return false;
    const limit = new Date(new Date(o.created_at).getTime() + overdueDays * 86_400_000);
    return limit < todayStart;
  }).map((o) => ({ id: o.id, customer_name: o.customer_name, due_date: o.due_date, created_at: o.created_at,
    order_status: o.order_status, balance_rm: o.balance_rm }));
  const installations = orders
    .filter((o) => o.order_date === today.dmy && o.order_status !== "Cancelled")
    .map((o) => ({ id: o.id, customer_name: o.customer_name, car_model: o.car_model, time: o.installation_time, order_status: o.order_status }))
    .sort((x, y) => String(x.time ?? "").localeCompare(String(y.time ?? "")));

  const { count } = await db.from("enquiries").select("id", { count: "exact", head: true }).eq("status", "New");

  return { date: today.iso, business_name: settings?.business_name ?? "Steermaster", low_stock: lowStock,
    overdue_orders: overdue, today_installations: installations, new_enquiries: count ?? 0 };
}

// deno-lint-ignore no-explicit-any
function buildMessage(a: any) {
  const subject = `${a.business_name} daily summary ${a.date}: ${a.low_stock.length} low stock, ${a.overdue_orders.length} overdue, ${a.today_installations.length} installations, ${a.new_enquiries} new enquiries`;
  const text: string[] = [`${a.business_name} - daily summary for ${a.date}`, ""];
  const html: string[] = [`<h2>${esc(a.business_name)} - daily summary for ${esc(a.date)}</h2>`];
  const section = (title: string, lines: string[], empty: string) => {
    text.push(title.toUpperCase());
    html.push(`<h3>${esc(title)}</h3>`);
    if (lines.length === 0) { text.push(`  ${empty}`, ""); html.push(`<p>${esc(empty)}</p>`); return; }
    lines.forEach((l) => text.push(`  - ${l}`));
    text.push("");
    html.push(`<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
  };
  section(`Low stock (${a.low_stock.length})`,
    // deno-lint-ignore no-explicit-any
    a.low_stock.map((p: any) => `${p.product_name}: ${p.available} available, ${p.sold_90d} sold in 90 days`),
    "No products are low on stock.");
  section(`Overdue orders (${a.overdue_orders.length})`,
    // deno-lint-ignore no-explicit-any
    a.overdue_orders.map((o: any) => `#${o.id} ${o.customer_name || "-"}, ${o.due_date ? `due ${o.due_date}` : `created ${String(o.created_at).slice(0, 10)}`}, balance ${fmtRM(o.balance_rm)}`),
    "No overdue orders.");
  section(`Today's installations (${a.today_installations.length})`,
    // deno-lint-ignore no-explicit-any
    a.today_installations.map((o: any) => `${o.time || "time not set"} - #${o.id} ${o.customer_name || "-"} (${o.car_model || "-"}), ${o.order_status}`),
    "No installations today.");
  section("New enquiries", [`${a.new_enquiries} waiting for a reply`].filter(() => a.new_enquiries > 0), "No new enquiries.");
  return { subject, text: text.join("\n"), html: html.join("\n") };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const secret = Deno.env.get("CRON_SECRET") ?? "";
  if (!secret || !safeEqual(req.headers.get("x-cron-secret") ?? "", secret)) return json({ error: "Unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !key) return json({ error: "Missing Supabase env" }, 500);

  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const summary = await buildSummary(db);
    const message = buildMessage(summary);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const to = Deno.env.get("SUMMARY_EMAIL_TO");
    const from = Deno.env.get("SUMMARY_EMAIL_FROM");
    if (!resendKey || !to || !from) {
      return json({ sent: false, reason: "RESEND_API_KEY, SUMMARY_EMAIL_TO and SUMMARY_EMAIL_FROM must all be set to send", subject: message.subject, text: message.text, summary });
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: to.split(",").map((s) => s.trim()).filter(Boolean), subject: message.subject, text: message.text, html: message.html }),
    });
    if (!res.ok) return json({ sent: false, error: `Resend responded ${res.status}`, detail: await res.text() }, 502);
    return json({ sent: true, to, subject: message.subject, summary });
  } catch (e) {
    console.error("daily-summary error", e);
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, 500);
  }
});
