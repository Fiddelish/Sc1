import { adminClient, json, options, stripeObjectId } from "../_shared/index.ts";

const encoder = new TextEncoder();

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function validStripeSignature(body: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(",").map((part) => part.split("=", 2));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value || "");
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`))));
  return signatures.some((signature) => constantTimeEqual(expected, signature));
}

function epochIso(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000).toISOString() : null;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return options(request);
  if (request.method !== "POST") return json(request, { error: "Method not allowed." }, 405);

  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  const signature = request.headers.get("stripe-signature") || "";
  if (!secret) return json(request, { error: "Webhook is not configured." }, 503);

  const rawBody = await request.text();
  if (!(await validStripeSignature(rawBody, signature, secret))) return json(request, { error: "Invalid Stripe signature." }, 400);

  let event: Record<string, unknown>;
  try { event = JSON.parse(rawBody); } catch (_) { return json(request, { error: "Invalid event payload." }, 400); }
  const object = ((event.data as Record<string, unknown> | undefined)?.object || {}) as Record<string, unknown>;
  const type = String(event.type || "");
  const supabase = adminClient();

  try {
    if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
      const metadata = (object.metadata || {}) as Record<string, unknown>;
      const mode = String(object.mode || "");
      if (mode === "payment" && object.payment_status === "paid") {
        const userId = String(metadata.supabase_user_id || object.client_reference_id || "");
        const eventSlug = String(metadata.event_slug || Deno.env.get("PPV_EVENT_SLUG") || "sc1-upcoming-ppv");
        const customerId = stripeObjectId(object.customer);
        const checkoutId = String(object.id || "");
        const paymentIntentId = stripeObjectId(object.payment_intent);
        if (!userId || !checkoutId || !customerId) return json(request, { error: "Checkout metadata is incomplete." }, 400);

        const customerSaved = await supabase.from("sc1_billing_customers")
          .upsert({ user_id: userId, stripe_customer_id: customerId }, { onConflict: "user_id" });
        if (customerSaved.error) throw customerSaved.error;
        const entitlementSaved = await supabase.from("sc1_ppv_entitlements").upsert({
          user_id: userId,
          event_slug: eventSlug,
          checkout_session_id: checkoutId,
          payment_intent_id: paymentIntentId,
          status: "active",
          paid_at: epochIso(object.created) || new Date().toISOString(),
        }, { onConflict: "user_id,event_slug" });
        if (entitlementSaved.error) throw entitlementSaved.error;
      }
    }

    if (type.startsWith("customer.subscription.")) {
      const metadata = (object.metadata || {}) as Record<string, unknown>;
      const customerId = stripeObjectId(object.customer);
      let userId = typeof metadata.supabase_user_id === "string" ? metadata.supabase_user_id : "";
      if (!userId && customerId) {
        const lookup = await supabase.from("sc1_billing_customers").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
        if (lookup.error) throw lookup.error;
        userId = lookup.data?.user_id || "";
      }
      if (!userId || !customerId) return json(request, { error: "Subscription metadata is incomplete." }, 400);

      const customerSaved = await supabase.from("sc1_billing_customers")
        .upsert({ user_id: userId, stripe_customer_id: customerId }, { onConflict: "user_id" });
      if (customerSaved.error) throw customerSaved.error;
      const items = object.items as Record<string, unknown> | undefined;
      const itemList = Array.isArray(items?.data) ? items.data as Record<string, unknown>[] : [];
      const firstPrice = itemList[0]?.price as Record<string, unknown> | undefined;
      const priceId = typeof firstPrice?.id === "string" ? firstPrice.id : null;
      const subscriptionType = metadata.subscription_type === "supporter" || (priceId && priceId === Deno.env.get("STRIPE_SUPPORTER_PRICE_ID"))
        ? "supporter"
        : "other";
      const saved = await supabase.from("sc1_subscriptions").upsert({
        stripe_subscription_id: String(object.id || ""),
        user_id: userId,
        stripe_customer_id: customerId,
        status: String(object.status || "unknown"),
        subscription_type: subscriptionType,
        price_id: priceId,
        current_period_end: epochIso(object.current_period_end),
        cancel_at_period_end: Boolean(object.cancel_at_period_end),
        cancel_at: epochIso(object.cancel_at),
        canceled_at: epochIso(object.canceled_at),
        updated_at: new Date().toISOString(),
      }, { onConflict: "stripe_subscription_id" });
      if (saved.error) throw saved.error;
    }

    if (type === "charge.refunded") {
      const paymentIntentId = stripeObjectId(object.payment_intent);
      if (paymentIntentId) {
        const revoked = await supabase.from("sc1_ppv_entitlements").update({ status: "revoked" }).eq("payment_intent_id", paymentIntentId);
        if (revoked.error) throw revoked.error;
      }
    }
  } catch (error) {
    console.error("Stripe webhook processing failed", error);
    return json(request, { error: "Could not process billing update." }, 500);
  }

  return json(request, { received: true });
});
