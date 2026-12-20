import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireEnv } from "./env";

let admin: SupabaseClient | undefined;
let anon: SupabaseClient | undefined;

const options = { auth: { persistSession: false, autoRefreshToken: false } } as const;

/** Service-role client: bypasses RLS. Server-side and scripts only. */
export function supabaseAdmin(): SupabaseClient {
  admin ??= createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    options,
  );
  return admin;
}

/** Anon client: read-only through RLS (documents, chunks, hybrid_search). */
export function supabasePublic(): SupabaseClient {
  anon ??= createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    options,
  );
  return anon;
}
