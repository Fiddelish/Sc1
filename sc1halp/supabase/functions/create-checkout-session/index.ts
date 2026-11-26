import { adminClient, authenticatedUser, json, options, resolveSiteOrigin, stripeRequest } from "../_shared/index.ts";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return options(request);
  if (request.method !== "POST") return json(request, { error: "Method not allowed." }, 405);

  const origin = resolveSiteOrigin(request);
  if (!origin) return json(request, { error: "This site is not allowed to start checkout." }, 403);
  const auth = await authenticatedUser(request);
  if (!auth.user) return json(request, { error: auth.error }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch (_) { return json(request, { error: "Invalid checkout request." }, 400); }
  if (body.kind !== "ppv" && body.kind !== "supporter") return json(request, { error: "Unsupported purchase type." }, 400);

  const userId = String(auth.user.id);
  const email = typeof auth.user.email === "string" ? auth.user.email : "";
  const kind = body.kind;
  const priceId = kind === "supporter" ? Deno.env.get("STRIPE_SUPPORTER_PRICE_ID") : Deno.env.get("STRIPE_PPV_PRICE_ID");
  const eventSlug = Deno.env.get("PPV_EVENT_SLUG") || "sc1-upcoming-ppv";
  if (!priceId) return json(request, { error: kind === "supporter" ? "Supporter checkout is not configured yet." : "PPV checkout is not configured yet." }, 503);

  const supabase = adminClient();
  let supporterActive = false;
  if (kind === "supporter") {
    const subscriptions = await supabase.from("sc1_subscriptions")
      .select("status,subscription_type,current_period_end")
      .eq("user_id", userId)
      .eq("subscription_type", "supporter")
      .eq("status", "active");
    if (subscriptions.error) return json(request, { error: "Billing is being set up. Please try again later." }, 503);
    supporterActive = (subscriptions.data || []).some((item: Record<string, unknown>) =>
      !item.current_period_end || new Date(String(item.current_period_end)).getTime() > Date.now());
    if (supporterActive) return json(request, { error: "This account already has an active supporter subscription." }, 409);
  } else {
    const activeEntitlement = await supabase.from("sc1_ppv_entitlements")
      .select("access_ends_at")
      .eq("user_id", userId)
      .eq("event_slug", eventSlug)
      .eq("status", "active")
      .maybeSingle();
    if (activeEntitlement.error) return json(request, { error: "Billing is being set up. Please try again later." }, 503);
    if (activeEntitlement.data && (!activeEntitlement.data.access_ends_at || new Date(activeEntitlement.data.access_ends_at).getTime() > Date.now())) {
      return json(request, { error: "This account already has access to this PPV." }, 409);
    }
    const subscriptions = await supabase.from("sc1_subscriptions")
      .select("status,subscription_type,current_period_end")
      .eq("user_id", userId)
      .eq("subscription_type", "supporter")
      .eq("status", "active");
    if (subscriptions.error) return json(request, { error: "Billing is being set up. Please try again later." }, 503);
    supporterActive = (subscriptions.data || []).some((item: Record<string, unknown>) =>
      !item.current_period_end || new Date(String(item.current_period_end)).getTime() > Date.now());
    if (supporterActive && !Deno.env.get("SUPPORTER_PPV_COUPON_ID")) {
      return json(request, { error: "The supporter PPV discount is not configured yet." }, 503);
    }
  }

  let customerId: string | null = null;
  const existing = await supabase.from("sc1_billing_customers").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
  if (existing.error) return json(request, { error: "Billing is being set up. Please try again later." }, 503);
  customerId = existing.data?.stripe_customer_id || null;

  if (!customerId) {
    const customerParams = new URLSearchParams();
    if (email) customerParams.set("email", email);
    customerParams.set("metadata[supabase_user_id]", userId);
    const customer = await stripeRequest("customers", customerParams, `sc1-customer-${userId}`);
    if (!customer.data || typeof customer.data.id !== "string") return json(request, { error: customer.error || "Could not create a billing profile." }, customer.status || 502);
    customerId = customer.data.id;
    const saved = await supabase.from("sc1_billing_customers").upsert({ user_id: userId, stripe_customer_id: customerId }, { onConflict: "user_id" });
    if (saved.error) return json(request, { error: "Could not save the billing profile. Please try again." }, 503);
  }

  const params = new URLSearchParams();
  params.set("mode", kind === "supporter" ? "subscription" : "payment");
  params.set("customer", customerId);
  params.set("client_reference_id", userId);
  params.set("line_items[0][price]", priceId);
  params.set("line_items[0][quantity]", "1");
  params.set("success_url", `${origin}/index.html?checkout=${kind === "supporter" ? "supporter-success" : "ppv-success"}#gallery`);
  params.set("cancel_url", `${origin}/index.html?checkout=${kind === "supporter" ? "supporter-cancelled" : "ppv-cancelled"}#gallery`);
  params.set("metadata[supabase_user_id]", userId);
  params.set("metadata[purchase_kind]", kind);
  if (kind === "supporter") {
    params.set("metadata[subscription_type]", "supporter");
    params.set("subscription_data[metadata][supabase_user_id]", userId);
    params.set("subscription_data[metadata][subscription_type]", "supporter");
  } else {
    params.set("metadata[event_slug]", eventSlug);
    params.set("payment_intent_data[metadata][supabase_user_id]", userId);
    params.set("payment_intent_data[metadata][event_slug]", eventSlug);
    if (supporterActive) params.set("discounts[0][coupon]", Deno.env.get("SUPPORTER_PPV_COUPON_ID") || "");
  }

  const checkout = await stripeRequest("checkout/sessions", params, `sc1-ppv-${userId}-${crypto.randomUUID()}`);
  if (!checkout.data || typeof checkout.data.url !== "string") {
    return json(request, { error: checkout.error || "Could not start secure checkout." }, checkout.status || 502);
  }
  return json(request, { url: checkout.data.url });
});
