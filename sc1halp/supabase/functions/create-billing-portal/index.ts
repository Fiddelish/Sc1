import { adminClient, authenticatedUser, json, options, resolveSiteOrigin, stripeRequest } from "../_shared/index.ts";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return options(request);
  if (request.method !== "POST") return json(request, { error: "Method not allowed." }, 405);

  const origin = resolveSiteOrigin(request);
  if (!origin) return json(request, { error: "This site is not allowed to open billing." }, 403);
  const auth = await authenticatedUser(request);
  if (!auth.user) return json(request, { error: auth.error }, 401);

  const supabase = adminClient();
  const { data, error } = await supabase.from("sc1_billing_customers")
    .select("stripe_customer_id").eq("user_id", String(auth.user.id)).maybeSingle();
  if (error) return json(request, { error: "Billing is being set up. Please try again later." }, 503);
  if (!data?.stripe_customer_id) return json(request, { error: "No Stripe billing profile is linked to this account yet." }, 404);

  const params = new URLSearchParams();
  params.set("customer", data.stripe_customer_id);
  params.set("return_url", `${origin}/index.html#gallery`);
  const portal = await stripeRequest("billing_portal/sessions", params);
  if (!portal.data || typeof portal.data.url !== "string") {
    return json(request, { error: portal.error || "Could not open subscription management." }, portal.status || 502);
  }
  return json(request, { url: portal.data.url });
});
