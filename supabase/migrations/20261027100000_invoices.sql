-- Past invoices: one row per invoice PDF generated from the Orders page.
-- `data` is the exact TemplateInvoiceData snapshot (including invoice number and issue time),
-- so an old invoice can be re-downloaded identically even after the orders change.
-- Additive only: new table, trigger and policies; nothing existing is altered.

create table if not exists public.invoices (
  id bigint generated always as identity primary key,
  invoice_number text not null,
  issued_at timestamptz not null default now(),
  order_ids bigint[] not null default '{}',
  customer_number text not null default '',
  car_model text not null default '',
  car_plate text not null default '',
  location text not null default 'KL' check (location in ('KL', 'JB')),
  item_count integer not null default 0 check (item_count >= 0),
  total_rm numeric(12, 2) not null default 0,
  deposit_rm numeric(12, 2) not null default 0,
  balance_rm numeric(12, 2) not null default 0,
  data jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists invoices_issued_idx on public.invoices (issued_at desc, id desc);
create index if not exists invoices_phone_idx on public.invoices (public.phone_key(customer_number));

-- The signed-in user is always recorded as the creator (cannot be spoofed from the client).
create or replace function public.invoices_set_creator()
returns trigger language plpgsql as $$
begin
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end $$;
drop trigger if exists invoices_set_creator on public.invoices;
create trigger invoices_set_creator before insert on public.invoices
  for each row execute function public.invoices_set_creator();

-- Invoices are a record of what was issued: staff can read and add, nobody edits,
-- only owners/admins can delete.
alter table public.invoices enable row level security;
drop policy if exists "Staff read invoices" on public.invoices;
create policy "Staff read invoices" on public.invoices for select to authenticated using (public.is_staff());
drop policy if exists "Staff insert invoices" on public.invoices;
create policy "Staff insert invoices" on public.invoices for insert to authenticated with check (public.is_staff());
drop policy if exists "Managers delete invoices" on public.invoices;
create policy "Managers delete invoices" on public.invoices for delete to authenticated using (public.is_manager());
revoke all on public.invoices from anon;
revoke update on public.invoices from authenticated;
revoke execute on function public.invoices_set_creator() from public, anon;
