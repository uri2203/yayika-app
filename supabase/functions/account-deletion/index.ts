// ============================================================
// Yayika — account-deletion Edge Function
// Self-service account deletion (required by Apple App Store
// Review Guideline 5.1.1(v) and Google Play).
// Called from the app with the signed-in user's JWT:
//   POST {}  -> deletes the caller's account and personal data
// Financial ledgers (purchases, commissions, payouts) are kept
// for tax/billing obligations, as stated in the privacy notice.
// ============================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Fiscal/billing tables kept for legal obligation (anonymized rows):
const KEEP_TABLES = new Set([
  "yayika_purchases",
  "yayika_commissions",
  "yayika_payouts",
  "yayika_payout_requests",
  "yayika_earnings",
  "yayika_referrals",
  "yayika_subscriptions",
]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Only ever return a Stripe key (same rule as the web repo's stripe-webhook).
function stripeKeyFromEnv(): string {
  const candidates = [Deno.env.get("STRIPE_SECRET_KEY") ?? "", Deno.env.get("SERVICE_ROLE_KEY") ?? ""];
  for (const prefix of ["sk", "rk"]) {
    for (const c of candidates) {
      if (c.startsWith(`${prefix}_live_`) || c.startsWith(`${prefix}_test_`)) return c;
    }
  }
  return "";
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabase = createClient(supabaseUrl, serviceKey);

  // Resolve the caller from their user JWT (gateway verified the signature)
  const authHeader = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userError } = await supabase.auth.getUser(authHeader);
  const uid = userData?.user?.id;
  if (userError || !uid) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 0. Stop billing first. Deleting the account must never leave a live
  //    Stripe subscription charging her every month.
  const { data: subs } = await supabase
    .from("yayika_subscriptions")
    .select("stripe_subscription_id, status")
    .eq("user_id", uid);
  const liveSubs = (subs ?? []).filter((s: { stripe_subscription_id?: string | null; status?: string | null }) =>
    s.stripe_subscription_id && !["cancelled", "canceled"].includes(String(s.status ?? "")));
  if (liveSubs.length) {
    const stripeKey = stripeKeyFromEnv();
    if (!stripeKey) {
      return json({ error: "billing_unavailable", detail: "Could not cancel the active subscription; nothing was deleted." }, 503);
    }
    for (const s of liveSubs) {
      const r = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(s.stripe_subscription_id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      // 404 = already gone in Stripe: fine.
      if (!r.ok && r.status !== 404) {
        const detail = await r.text().catch(() => "");
        console.error("Stripe cancel failed", r.status, detail.slice(0, 200));
        return json({ error: "billing_cancel_failed", detail: "Could not cancel the active subscription; nothing was deleted." }, 502);
      }
    }
  }

  // 1. Discover every public table with a user_id column and purge the
  //    user's rows (except the fiscal whitelist). Future-proof: new
  //    tables are covered automatically. PostgREST does not expose
  //    information_schema, so discovery goes through a service-only RPC.
  const { data: tableNames, error: colError } = await supabase.rpc("yayika_user_tables");
  if (colError || !Array.isArray(tableNames)) {
    // Without the table list we can't promise her data is gone: fail loudly
    // instead of reporting success.
    console.error("yayika_user_tables failed:", colError?.message);
    return json({ error: "delete_failed", detail: "Could not list personal data tables; nothing was deleted." }, 500);
  }

  const purged: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  for (const tableName of tableNames) {
    if (KEEP_TABLES.has(tableName)) {
      skipped.push(tableName);
      continue;
    }
    const { error } = await supabase.from(tableName).delete().eq("user_id", uid);
    if (error) failed.push(tableName);
    else purged.push(tableName);
  }

  // 1b. Fiscal rows are kept for tax records, but anonymized for real:
  //     amounts and dates stay; email, names and bank details go.
  const ANONYMIZE: Record<string, Record<string, null>> = {
    yayika_purchases: { user_email: null },
    yayika_subscriptions: { email: null },
    yayika_payouts: { payout_details: null },
    yayika_payout_requests: { payout_details: null },
  };
  for (const [table, patch] of Object.entries(ANONYMIZE)) {
    if (!skipped.includes(table)) continue;
    const { error } = await supabase.from(table).update(patch).eq("user_id", uid);
    if (error) console.warn(`anonymize ${table}:`, error.message);
  }
  // Affiliate rows use affiliate_id: clear payout details there too.
  const { data: aff } = await supabase.from("yayika_affiliates").select("id").eq("user_id", uid).maybeSingle();
  if (aff?.id) {
    for (const table of ["yayika_payouts", "yayika_payout_requests"]) {
      const { error } = await supabase.from(table).update({ payout_details: null }).eq("affiliate_id", aff.id);
      if (error) console.warn(`anonymize ${table} by affiliate:`, error.message);
    }
  }

  // Circles she created or was invited to by email.
  await supabase.from("yayika_circle_invites").delete().eq("invited_user_id", uid);
  await supabase.from("yayika_circles").update({ creator_id: null }).eq("creator_id", uid);

  if (failed.length) {
    return json({ error: "delete_incomplete", detail: `Could not delete from: ${failed.join(", ")}` }, 500);
  }

  // 2. Profile row is keyed by id (== auth uid), not user_id
  await supabase.from("yayika_profiles").delete().eq("id", uid);

  // 3. Delete the auth user (cascades MFA/sessions)
  const { error: deleteError } = await supabase.auth.admin.deleteUser(uid);
  if (deleteError) {
    return new Response(JSON.stringify({ error: "delete_failed", detail: deleteError.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(
    JSON.stringify({ success: true, purged_tables: purged.length, kept_fiscal_tables: skipped }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
