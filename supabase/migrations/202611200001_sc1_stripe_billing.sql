create table if not exists public.sc1_billing_customers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.sc1_subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_customer_id text not null,
  status text not null,
  subscription_type text not null default 'other',
  price_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  cancel_at timestamptz,
  canceled_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.sc1_subscriptions
  add column if not exists subscription_type text not null default 'other';

create index if not exists sc1_subscriptions_user_status_idx
  on public.sc1_subscriptions (user_id, status);

create table if not exists public.sc1_ppv_entitlements (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_slug text not null,
  checkout_session_id text not null unique,
  payment_intent_id text unique,
  status text not null default 'active' check (status in ('active', 'revoked')),
  paid_at timestamptz not null default now(),
  access_ends_at timestamptz,
  primary key (user_id, event_slug)
);

create index if not exists sc1_ppv_entitlements_user_status_idx
  on public.sc1_ppv_entitlements (user_id, status);

alter table public.sc1_billing_customers enable row level security;
alter table public.sc1_subscriptions enable row level security;
alter table public.sc1_ppv_entitlements enable row level security;

revoke all on public.sc1_billing_customers from anon, authenticated;
revoke all on public.sc1_subscriptions from anon, authenticated;
revoke all on public.sc1_ppv_entitlements from anon, authenticated;

grant usage on schema public to authenticated, service_role;
grant select on public.sc1_subscriptions to authenticated;
grant select on public.sc1_ppv_entitlements to authenticated;
grant all on public.sc1_billing_customers to service_role;
grant all on public.sc1_subscriptions to service_role;
grant all on public.sc1_ppv_entitlements to service_role;

drop policy if exists "Users can read their own SC1 subscriptions" on public.sc1_subscriptions;
create policy "Users can read their own SC1 subscriptions"
  on public.sc1_subscriptions for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own SC1 PPV access" on public.sc1_ppv_entitlements;
create policy "Users can read their own SC1 PPV access"
  on public.sc1_ppv_entitlements for select to authenticated
  using (auth.uid() = user_id);

comment on table public.sc1_billing_customers is 'Private server-side mapping from Supabase users to Stripe customers.';
comment on table public.sc1_subscriptions is 'Stripe subscription state synchronized by the signed webhook; users can read only their own rows.';
comment on table public.sc1_ppv_entitlements is 'Paid PPV access granted only after a verified Stripe webhook.';

insert into storage.buckets (id, name, public)
values ('sc1-ppv', 'sc1-ppv', false)
on conflict (id) do update set public = false;
