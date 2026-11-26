import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://supercleanone.com",
  "https://www.supercleanone.com",
  "http://127.0.0.1:8081",
  "http://localhost:8081",
]);

export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") || "https://supercleanone.com";
  const allowOrigin = allowedOrigins.has(origin) ? origin : "https://supercleanone.com";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(request: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders(request), "Content-Type": "application/json; charset=utf-8" },
  });
}

export function options(request: Request): Response {
  return new Response("ok", { status: 200, headers: corsHeaders(request) });
}

export function resolveSiteOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  return origin && allowedOrigins.has(origin) ? origin : null;
}

export function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) throw new Error("Supabase server credentials are unavailable");
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function authenticatedUser(request: Request): Promise<{ user: Record<string, unknown> | null; error: string | null }> {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return { user: null, error: "Sign in to continue." };
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) return { user: null, error: "Authentication is not configured." };
  try {
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authorization },
    });
    if (!response.ok) return { user: null, error: "Your session expired. Please sign in again." };
    const user = await response.json();
    return user && typeof user.id === "string" ? { user, error: null } : { user: null, error: "Sign in to continue." };
  } catch (_) {
    return { user: null, error: "Could not validate your account. Try again." };
  }
}

export async function stripeRequest(path: string, params: URLSearchParams, idempotencyKey?: string): Promise<{ data: Record<string, unknown> | null; error: string | null; status: number }> {
  const secret = Deno.env.get("STRIPE_SECRET_KEY") || Deno.env.get("stripe_secret_key");
  if (!secret) return { data: null, error: "Stripe is not configured yet.", status: 503 };
  try {
    const response = await fetch(`https://api.stripe.com/v1/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/x-www-form-urlencoded",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: params.toString(),
    });
    const result = await response.json();
    if (!response.ok) {
      const message = result?.error?.message;
      return { data: null, error: typeof message === "string" ? message : "Stripe could not process this request.", status: response.status };
    }
    return { data: result, error: null, status: response.status };
  } catch (_) {
    return { data: null, error: "Could not reach Stripe. Please try again.", status: 502 };
  }
}

export function stripeObjectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof (value as { id?: unknown }).id === "string") {
    return (value as { id: string }).id;
  }
  return null;
}
