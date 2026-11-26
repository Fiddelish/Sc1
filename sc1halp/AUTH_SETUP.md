# SC1 account popup setup

The shared navigation now contains Login and Register dialogs on all site pages. Authentication is handled by Supabase Auth; passwords are sent directly to Supabase over HTTPS and are never stored by this website. The registration username is saved as Supabase user metadata. Sign-in uses email and password (not username).

The account UI uses Supabase Auth and hCaptcha. PPV checkout and account billing are prepared with Supabase Edge Functions and Stripe, but are not live until the billing migration, functions, Stripe products, and server-side keys are configured. Never put a Supabase `service_role` key, Stripe secret key, Stripe webhook secret, or hCaptcha secret in a browser file.

## Current SC1 project

- Organization: `SC1` on the Free plan.
- Project: `SC1 Accounts`, project ref `dvylnuacfgkqtagvrzei`, in West EU (Ireland).
- Email/password signups are enabled; email confirmation is temporarily disabled at the user's request; the server minimum password length is 8.
- The site URL and production, www, and local redirect URLs are configured.
- The username-validation SQL function is installed and the **Before User Created** hook is enabled.
- hCaptcha is enabled in Supabase with the server-side secret, and the public site key is configured in `sc1-config.js`.
- Stripe PPV checkout, webhook entitlement sync, and customer portal source are prepared under `supabase/functions/`; deploy and configure them using [`STRIPE_SETUP.md`](STRIPE_SETUP.md) before taking payments.
- Custom SMTP is not configured. Supabase's built-in sender is limited to project team addresses and is not suitable for public account confirmations.

## Configure the project

1. The dedicated `SC1 Accounts` project is in the `SC1` Free organization, using West EU (Ireland). Automatic API grants to new tables are disabled and automatic RLS is on for new tables. The database password is entered only in Supabase and must never be added to this repository.
2. Run [`supabase/migrations/202611160001_sc1_signup_validation.sql`](supabase/migrations/202611160001_sc1_signup_validation.sql) in the Supabase SQL Editor. In Authentication > Hooks, enable the **Before User Created** hook and select `public.sc1_validate_before_user_created`. This validates the username on Supabase's server before it stores the account. Do not skip this step.
3. In Authentication settings, enable email/password signups and set the minimum password length to at least 8. Email confirmation is temporarily off; turn it back on when you want verified email addresses. Configure custom SMTP before then so confirmation emails reach public email addresses; Supabase's built-in sender is limited to organization team addresses and low volume.
4. Set the project Site URL to `https://supercleanone.com`. Add the redirect URLs `https://supercleanone.com/**`, `https://www.supercleanone.com/**`, and (for local testing) `http://127.0.0.1:8081/**` to the Auth redirect allowlist.
5. Create an hCaptcha site for `supercleanone.com` (and `www.supercleanone.com` if hCaptcha domain restrictions are enabled). In Supabase Auth > Attack Protection, select hCaptcha, enter its secret in **Captcha secret**, and enable CAPTCHA protection. This secret is now configured. Supabase validates each token server-side. The page asks for CAPTCHA on both login and registration.
6. Copy the Supabase project URL and its public publishable key (or legacy anon key), plus the hCaptcha site key, into the `auth` block in `sc1-config.js`:

   ```js
   auth: {
     supabaseUrl: "https://YOUR_PROJECT_REF.supabase.co",
     supabasePublishableKey: "YOUR_PUBLIC_PUBLISHABLE_KEY",
    captchaProvider: "hcaptcha",
    hcaptchaSiteKey: "YOUR_HCAPTCHA_SITE_KEY",
   },
   ```

7. Publish the static site after configuring the public values. While email confirmation remains temporarily disabled, test fresh registration, login, invalid credentials, CAPTCHA failure/expiry, logout, and mobile layout before announcing the feature.

Only the project URL, publishable/anon key, and hCaptcha site key belong in `sc1-config.js`; these are browser-visible values. The hCaptcha secret stays in Supabase settings. Never use a Supabase secret/service-role key in this static site.

## Supabase behavior

- Supabase Auth stores user accounts in its managed database and applies its password hashing, session, email-verification, and Auth rate-limit controls.
- The client sends `captchaToken` with sign-in and sign-up requests; the secret used to verify it stays server-side in Supabase.
- A Supabase **Before User Created** Auth Hook validates the registration username on the server. The username is stored as user metadata for display only; do not use user-editable metadata for authorization or roles.
- Email confirmation is temporarily disabled: sign-up can create a session without verifying ownership of the email address, and no confirmation email is sent. Turn it back on when custom SMTP is ready.
- Sign-up errors avoid exposing whether an email is already registered. Invalid login attempts show the required generic message: `Username or password is wrong.`
- The client uses only the public publishable/anon key. Do not add client-side database table access or disable Row Level Security for this flow.
- PPV media access requires a signed-in account and a confirmed event purchase. Active SC1 Supporter subscribers receive a discount on that PPV checkout; membership alone does not unlock the event. The client can read only the signed-in user's entitlement rows; only the signed Stripe webhook can grant or revoke access.

## References

- [Supabase JavaScript installation](https://supabase.com/docs/reference/javascript/installing)
- [Supabase CAPTCHA protection](https://supabase.com/docs/guides/auth/auth-captcha)
- [Supabase sign-up](https://supabase.com/docs/reference/javascript/auth-signup)
- [Supabase password sign-in](https://supabase.com/docs/reference/javascript/auth-signinwithpassword)
- [Supabase custom SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp)
- [Stripe PPV setup](STRIPE_SETUP.md)
