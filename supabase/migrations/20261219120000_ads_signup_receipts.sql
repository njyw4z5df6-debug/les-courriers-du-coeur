create table public.ads_signup_receipts (
  member_fingerprint text primary key check (member_fingerprint ~ '^[0-9a-f]{64}$'),
  receipt_hash text not null unique check (receipt_hash ~ '^[0-9a-f]{64}$'),
  event_id uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default (now()+interval '5 minutes'),
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.ads_signup_receipts enable row level security;
revoke all on public.ads_signup_receipts from public, anon, authenticated;
grant select,insert,update,delete on public.ads_signup_receipts to service_role;
comment on table public.ads_signup_receipts is 'Opt-in ad attribution receipts, no raw member ID, email, text or click identifier. Expiry is enforced atomically. Cleanup on issue.';

