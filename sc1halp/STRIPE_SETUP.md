# SC1 Stripe PPV setup

The repository contains Stripe Checkout for one-time PPV purchases on the PPV page and a recurring SC1 Supporter plan, plus supporter discounts, webhook access sync, a billing panel, and the customer portal. It does not take payments until the steps below are completed in the SC1 Supabase and Stripe dashboards.

## What the integration does

- Requires a valid Supabase user session before creating checkout or opening billing management.
- Creates a Stripe hosted Checkout Session for the server-configured one-time PPV Price ID. The browser cannot choose or change the Stripe price.
- Creates a recurring Supporter Checkout Session. Active supporters receive the server-configured Stripe coupon automatically when they buy an event PPV from the PPV page.
- The discount check is server-side and tied to the signed-in Supabase account's active Supporter subscription. Ordinary accounts cannot choose or apply that coupon.
- Grants PPV access only after a valid Stripe-signed webhook confirms payment.
- Keeps PPV media in a private Supabase Storage bucket and returns a short-lived signed link only after a server-side entitlement check.
- Stores billing records in Supabase with Row Level Security. A user can read only their own subscription and PPV access rows; browser clients cannot grant, change, or revoke access.
- Shows subscriptions and purchases in the Account panel. The Manage subscription button opens Stripe's customer portal, where cancellation and renewal/resume options are controlled by the portal settings.
- Removes PPV access after a Stripe refund webhook.

## Configure Stripe

1. In Stripe, create a product for the PPV event and add a **one-time** price. Copy its `price_...` ID. The event's Stripe Checkout page displays the actual price and currency.
2. Create an SC1 Supporter product with a **recurring** price (for example, monthly or yearly) and copy its `price_...` ID.
3. Create a Stripe coupon for the supporter discount. Choose the percentage or fixed amount and currency, and restrict it to the PPV event product if available. Copy its `coupon_...` ID. Checkout applies it only to PPV purchases by active supporters.
4. In Stripe's customer portal settings, enable subscription cancellation and, if desired, reactivation/resume and payment-method updates.
5. Add a webhook endpoint with this URL:

   ```text
   https://dvylnuacfgkqtagvrzei.supabase.co/functions/v1/stripe-webhook
   ```

   Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, and `charge.refunded`. Copy the endpoint's signing secret.

## Configure Supabase

1. Run [`supabase/migrations/202611200001_sc1_stripe_billing.sql`](supabase/migrations/202611200001_sc1_stripe_billing.sql) in the SC1 Accounts SQL Editor.
   This migration creates the private `sc1-ppv` Storage bucket; if that bucket already exists, it sets it to private.
2. Deploy the functions in `supabase/functions/` to project `dvylnuacfgkqtagvrzei`. The local [`supabase/config.toml`](supabase/config.toml) keeps JWT verification on for checkout and portal calls, and off only for Stripe's signed webhook.

   ```text
   supabase login
   supabase link --project-ref dvylnuacfgkqtagvrzei
   supabase functions deploy create-checkout-session
   supabase functions deploy create-billing-portal
   supabase functions deploy get-ppv-media-url
   supabase functions deploy stripe-webhook
   ```
3. In Supabase Project Settings → Edge Functions → Secrets, add:

   - `STRIPE_SECRET_KEY` — Stripe secret API key (`sk_test_...` while testing, then `sk_live_...` for launch).
   - `STRIPE_WEBHOOK_SECRET` — the webhook signing secret (`whsec_...`).
   - `STRIPE_PPV_PRICE_ID` — the one-time PPV Price ID (`price_...`).
   - `STRIPE_SUPPORTER_PRICE_ID` — the recurring Supporter Price ID (`price_...`).
   - `SUPPORTER_PPV_COUPON_ID` — the supporter discount coupon ID (`coupon_...`).
   - `PPV_EVENT_SLUG` — optional; defaults to `sc1-upcoming-ppv` and must match `billing.ppvEventSlug` in `sc1-config.js`.
   - `PPV_MEDIA_PATH` — the object path of the event video after it is uploaded to the private `sc1-ppv` Storage bucket. Leave unset until the video is ready.
   - `PPV_STORAGE_BUCKET` — optional; defaults to `sc1-ppv`.
   - `PPV_MEDIA_URL_TTL_SECONDS` — optional signed-link lifetime, capped at six hours.

   Keep secret keys in Supabase Secrets only. Do not commit them or paste them into `sc1-config.js`, HTML, or chat.
4. Configure the Stripe webhook endpoint to the deployed function and send a test event from Stripe. Verify that a test Checkout purchase creates one row in `sc1_ppv_entitlements` and the signed-in user's PPV access unlocks.
5. Test cancellation and renewal/resume from the Account panel using Stripe's test mode before switching to live keys.

## Important limits

- No Stripe API key, product, price, webhook, migration, or Edge Function has been deployed from this repository yet.
- The PPV page has a protected player that requests a short-lived signed Storage URL from the server. Upload the media to the private bucket and set `PPV_MEDIA_PATH`; never add an unprotected media URL to public HTML.
- Verify `sc1-ppv` is a private bucket in Supabase Storage before uploading any event media.
- The Account panel lists subscriptions received through the Stripe webhook. Supporter membership can be canceled or resumed from Stripe's portal; it does not unlock PPV media on its own.
- The `sc1_billing_customers` table is private to server-side functions. Subscription and entitlement rows are read-only to authenticated users and written only by the webhook.
