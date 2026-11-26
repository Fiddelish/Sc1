import { adminClient, authenticatedUser, json, options } from "../_shared/index.ts";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return options(request);
  if (request.method !== "POST") return json(request, { error: "Method not allowed." }, 405);

  const auth = await authenticatedUser(request);
  if (!auth.user) return json(request, { error: auth.error }, 401);
  const userId = String(auth.user.id);
  const eventSlug = Deno.env.get("PPV_EVENT_SLUG") || "sc1-upcoming-ppv";
  const bucket = Deno.env.get("PPV_STORAGE_BUCKET") || "sc1-ppv";
  const mediaPath = Deno.env.get("PPV_MEDIA_PATH");
  if (!mediaPath) return json(request, { error: "PPV media has not been published yet." }, 404);

  const supabase = adminClient();
  const entitlement = await supabase.from("sc1_ppv_entitlements")
    .select("status,access_ends_at")
    .eq("user_id", userId)
    .eq("event_slug", eventSlug)
    .eq("status", "active")
    .maybeSingle();
  if (entitlement.error) return json(request, { error: "Could not verify PPV access." }, 503);

  const allowed = Boolean(entitlement.data && (!entitlement.data.access_ends_at || new Date(entitlement.data.access_ends_at).getTime() > Date.now()));
  if (!allowed) return json(request, { error: "A paid purchase for this PPV event is required." }, 403);

  const requestedTtl = Number(Deno.env.get("PPV_MEDIA_URL_TTL_SECONDS") || 21600);
  const ttl = Number.isFinite(requestedTtl) ? Math.max(300, Math.min(21600, Math.floor(requestedTtl))) : 21600;
  const signed = await supabase.storage.from(bucket).createSignedUrl(mediaPath, ttl);
  if (signed.error || !signed.data?.signedUrl) {
    console.error("Could not create PPV media URL", signed.error);
    return json(request, { error: "PPV media is not available right now." }, 503);
  }
  return json(request, { url: signed.data.signedUrl, expiresIn: ttl });
});
