-- Server-side validation for the SC1 email registration flow.
-- Enable this function as Supabase Auth's "Before User Created" hook.
create or replace function public.sc1_validate_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  signup_provider text;
  signup_username text;
begin
  signup_provider := event -> 'user' -> 'app_metadata' ->> 'provider';
  signup_username := event -> 'user' -> 'user_metadata' ->> 'username';

  if signup_provider is distinct from 'email' then
    return jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 400,
        'message', 'Only email and password registrations are supported.'
      )
    );
  end if;

  if signup_username is null or signup_username !~ '^[A-Za-z0-9_.-]{3,24}$' then
    return jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 400,
        'message', 'Username must be 3–24 characters using letters, numbers, dots, underscores or hyphens.'
      )
    );
  end if;

  return '{}'::jsonb;
end;
$$;

revoke all on function public.sc1_validate_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.sc1_validate_before_user_created(jsonb) to supabase_auth_admin;
