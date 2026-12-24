-- Local development / test accounts ONLY. NEVER run against the live project.
-- Password for all: LocalDemoOnly-2026!
--   owner@steermaster.test (owner), admin@steermaster.test (admin), sales@steermaster.test (sales)
--   nostaff@steermaster.test (signed-in user with no staff profile)
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt('LocalDemoOnly-2026!', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
  from (values
    ('11111111-1111-1111-1111-111111111111'::uuid, 'owner@steermaster.test'),
    ('22222222-2222-2222-2222-222222222222'::uuid, 'admin@steermaster.test'),
    ('33333333-3333-3333-3333-333333333333'::uuid, 'sales@steermaster.test'),
    ('44444444-4444-4444-4444-444444444444'::uuid, 'nostaff@steermaster.test')
  ) as u(id, email);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, jsonb_build_object('sub', id::text, 'email', email), 'email', now(), now(), now()
  from auth.users where email like '%@steermaster.test';

insert into public.staff_profiles (id, email, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'owner@steermaster.test', 'Owner (test)', 'owner'),
  ('22222222-2222-2222-2222-222222222222', 'admin@steermaster.test', 'Admin (test)', 'admin'),
  ('33333333-3333-3333-3333-333333333333', 'sales@steermaster.test', 'Sales (test)', 'sales');
