// Exportar mis datos (derecho de acceso: ARCO en Mexico, art. 15 RGPD).
//
// Devuelve en un JSON todo lo que Yayika guarda de la usuaria que llama:
// su cuenta, su perfil y sus filas de cada tabla con user_id (la misma lista
// que usa account-deletion, via la RPC de servicio yayika_user_tables).
// Solo la propia usuaria, con su sesion. No incluye datos de otras personas
// ni secretos (tokens de push se recortan).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MAX_ROWS = 5000;
// Columnas que no se entregan tal cual aunque sean de ella.
const REDACT: Record<string, string[]> = {
  yayika_push_tokens: ["expo_push_token"],
  yayika_push_subscriptions: ["subscription", "endpoint", "keys"],
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extra },
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabase = createClient(supabaseUrl, serviceKey);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return json({ error: "Unauthorized" }, 401);
  const uid = user.id;

  const { data: tableNames, error: listError } = await supabase.rpc("yayika_user_tables");
  if (listError || !Array.isArray(tableNames)) {
    console.error("yayika_user_tables failed:", listError?.message);
    return json({ error: "export_failed", detail: "Could not list personal data tables." }, 500);
  }

  const data: Record<string, unknown[]> = {};
  const failed: string[] = [];
  // Se leen varias tablas a la vez: una por una tardaba más de un minuto con
  // todas las tablas de la usuaria y el botón de descargar parecía no hacer nada.
  const tables = tableNames as string[];
  const CONCURRENCY = 10;
  for (let i = 0; i < tables.length; i += CONCURRENCY) {
    const batch = tables.slice(i, i + CONCURRENCY);
    const results = await Promise.all(batch.map(async (table) => {
      try {
        const { data: rows, error } = await supabase.from(table).select("*").eq("user_id", uid).limit(MAX_ROWS);
        return { table, rows, error };
      } catch (e) {
        return { table, rows: null, error: e };
      }
    }));
    for (const { table, rows, error } of results) {
      if (error) { failed.push(table); continue; }
      if (!rows?.length) continue;
      const hide = REDACT[table] ?? [];
      data[table] = rows.map((r: Record<string, unknown>) => {
        const copy = { ...r };
        for (const c of hide) if (c in copy) copy[c] = "[oculto]";
        return copy;
      });
    }
  }

  const { data: profile } = await supabase.from("yayika_profiles").select("*").eq("id", uid).maybeSingle();

  const body = {
    exported_at: new Date().toISOString(),
    account: {
      id: uid,
      email: user.email,
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at,
      // Lo que acepto al registrarse (version de terminos, aviso, idioma...).
      metadata: user.user_metadata ?? {},
    },
    profile: profile ?? null,
    data,
    incomplete_tables: failed,
  };

  const day = new Date().toISOString().slice(0, 10);
  return json(body, failed.length ? 207 : 200, {
    "Content-Disposition": `attachment; filename="yayika-mis-datos-${day}.json"`,
  });
});
