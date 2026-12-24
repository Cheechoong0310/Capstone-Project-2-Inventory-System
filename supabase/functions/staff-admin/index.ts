// Staff account administration: invite staff and send password resets.
// Runs with the service role, but only after verifying the caller is an active owner/admin.
// Deploy (owner action, not done by the build): supabase functions deploy staff-admin
// Required env (provided by Supabase): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Optional env: DASHBOARD_URL — the deployed dashboard; invite / reset links land on DASHBOARD_URL/login.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Role = "owner" | "admin" | "sales";
const ROLES: Role[] = ["owner", "admin", "sales"];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) return json({ error: "Function is not configured (missing Supabase env)." }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1. Verify the caller's JWT.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Missing authorization" }, 401);
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Invalid or expired session" }, 401);
  const caller = userData.user;

  // 2. Caller must be an active owner or admin.
  const { data: callerProfile, error: profileError } = await admin
    .from("staff_profiles")
    .select("id, role, is_active")
    .eq("id", caller.id)
    .maybeSingle();
  if (profileError) return json({ error: "Could not verify permissions" }, 500);
  if (!callerProfile?.is_active || !["owner", "admin"].includes(callerProfile.role)) {
    return json({ error: "Only owners and administrators can manage staff accounts." }, 403);
  }
  const callerRole = callerProfile.role as Role;

  // 3. Parse the request.
  let body: { action?: string; email?: string; full_name?: string; role?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const email = (body.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) return json({ error: "A valid email is required." }, 400);
  const dashboardUrl = (Deno.env.get("DASHBOARD_URL") ?? "").replace(/\/+$/, "");
  const redirectTo = dashboardUrl ? `${dashboardUrl}/login` : undefined;

  try {
    if (body.action === "invite") {
      const role = (body.role ?? "sales") as Role;
      if (!ROLES.includes(role)) return json({ error: "Invalid role." }, 400);
      if (role === "owner" && callerRole !== "owner") return json({ error: "Only an owner can invite another owner." }, 403);
      const fullName = (body.full_name ?? "").trim();
      if (!fullName) return json({ error: "Full name is required." }, 400);

      const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
        redirectTo,
      });
      if (inviteError || !invited.user) return json({ error: inviteError?.message ?? "Invitation failed." }, 400);

      // The checks above are the gate; this write uses the service role.
      const { error: upsertError } = await admin
        .from("staff_profiles")
        .upsert({ id: invited.user.id, email, full_name: fullName, role, is_active: true }, { onConflict: "id" });
      if (upsertError) return json({ error: `Invited, but the profile could not be saved: ${upsertError.message}` }, 500);

      await admin.from("staff_account_events").insert({
        staff_id: invited.user.id,
        actor_id: caller.id,
        event: "invited",
        detail: { role, email },
      });
      return json({ ok: true, user_id: invited.user.id });
    }

    if (body.action === "reset_password") {
      const { data: target } = await admin.from("staff_profiles").select("id, role").ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`)).maybeSingle();
      if (!target) return json({ error: "No staff account with that email." }, 404);
      if (target.role === "owner" && callerRole !== "owner") {
        return json({ error: "Only an owner can reset an owner's password." }, 403);
      }
      // resetPasswordForEmail sends the standard recovery email.
      const { error: resetError } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
      if (resetError) return json({ error: resetError.message }, 400);
      await admin.from("staff_account_events").insert({
        staff_id: target.id,
        actor_id: caller.id,
        event: "password_reset_sent",
        detail: {},
      });
      return json({ ok: true });
    }

    return json({ error: "Unknown action. Use 'invite' or 'reset_password'." }, 400);
  } catch (e) {
    console.error("staff-admin error", e);
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, 500);
  }
});
