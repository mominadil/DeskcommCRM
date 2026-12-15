-- manifest: **Invoices: client invoices as a provisioned module (ADR-0002, Sales CRM fork), for allow-listed organizations only.** Creates `public.fn_invoices_provisionar()` (no parameter, EXECUTE only for service_role) which creates `invoice_settings` (one row per organization: number prefix, seller and payment details), `invoices` (bill-to, line items as validated jsonb, a seller snapshot frozen at issue, integer paise, INR only), `invoice_payments` and `invoice_counters`, then calls `fn_proteger_modulo_provisionado()`. Also creates `fn_invoices_aloca_numero(org, year)` (service_role only), an atomic per-year counter like the proposals one: a number is never derived from existing rows, so a voided invoice keeps its number and nothing is reused. Reads are limited by RLS to organization admins. Which organizations may use the module is an installation setting (`platform_config` key `INVOICES_ORG_IDS`), checked by the app on every page and route. Numbered 8002 to stay clear of the upstream 0xxx/9xxx ranges. Idempotent; mirrored in the baseline.sql appendix before the anon sweep.

-- ---- invoices: client invoices (migration 8002, Sales CRM fork) ----
--
-- Every read and write goes through the service role after `requireRole("admin")`
-- and the organization allow-list in the API. RLS still limits direct reads to
-- the organization's admins, so a member with a session token sees nothing.
-- No GST: the module never stores a tax line or a tax registration.

create or replace function public.fn_invoices_provisionar()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $f$
begin
  create table if not exists public.invoice_settings (
    organization_id uuid primary key references public.organizations(id) on delete cascade,
    prefixo text not null default 'INV-' check (prefixo ~ '^[A-Za-z0-9/_-]{0,12}$'),
    vendedor_nome text check (vendedor_nome is null or char_length(vendedor_nome) <= 200),
    vendedor_endereco text check (vendedor_endereco is null or char_length(vendedor_endereco) <= 1000),
    vendedor_email text check (vendedor_email is null or char_length(vendedor_email) <= 200),
    vendedor_telefone text check (vendedor_telefone is null or char_length(vendedor_telefone) <= 60),
    dados_bancarios text check (dados_bancarios is null or char_length(dados_bancarios) <= 1000),
    upi text check (upi is null or char_length(upi) <= 100),
    notas_padrao text check (notas_padrao is null or char_length(notas_padrao) <= 2000),
    updated_at timestamptz not null default now()
  );

  create table if not exists public.invoices (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    status text not null default 'draft' check (status in ('draft', 'issued', 'void')),
    -- The number exists from issue on, and a voided invoice keeps it.
    numero integer check (numero is null or numero > 0),
    ano integer check (ano is null or ano between 2000 and 2999),
    numero_texto text check (numero_texto is null or char_length(numero_texto) <= 40),
    data_emissao date not null default current_date,
    vencimento date,
    cliente_nome text not null check (char_length(btrim(cliente_nome)) between 1 and 200),
    cliente_endereco text check (cliente_endereco is null or char_length(cliente_endereco) <= 1000),
    cliente_attn text check (cliente_attn is null or char_length(cliente_attn) <= 200),
    itens jsonb not null default '[]'::jsonb
      check (jsonb_typeof(itens) = 'array' and octet_length(itens::text) <= 100000),
    notas text check (notas is null or char_length(notas) <= 4000),
    -- Seller and payment details as they were at issue: later settings edits never change a sent invoice.
    vendedor jsonb check (vendedor is null or jsonb_typeof(vendedor) = 'object'),
    total_paise bigint not null default 0 check (total_paise >= 0),
    moeda text not null default 'INR' check (moeda = 'INR'),
    emitida_em timestamptz,
    anulada_em timestamptz,
    created_by uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((status = 'draft') = (numero is null)),
    check ((numero is null) = (ano is null) and (numero is null) = (numero_texto is null))
  );

  create table if not exists public.invoice_payments (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    invoice_id uuid not null references public.invoices(id) on delete cascade,
    pago_em date not null default current_date,
    valor_paise bigint not null check (valor_paise > 0),
    metodo text check (metodo is null or char_length(metodo) <= 60),
    referencia text check (referencia is null or char_length(referencia) <= 200),
    created_by uuid,
    created_at timestamptz not null default now()
  );

  create table if not exists public.invoice_counters (
    organization_id uuid not null references public.organizations(id) on delete cascade,
    ano integer not null,
    ultimo integer not null,
    primary key (organization_id, ano)
  );

  create unique index if not exists invoices_org_ano_numero_idx on public.invoices (organization_id, ano, numero);
  create index if not exists invoices_org_created_idx on public.invoices (organization_id, created_at desc);
  create index if not exists invoice_payments_invoice_idx on public.invoice_payments (invoice_id, pago_em);

  alter table public.invoice_settings enable row level security;
  alter table public.invoices enable row level security;
  alter table public.invoice_payments enable row level security;
  alter table public.invoice_counters enable row level security;

  drop policy if exists invoice_settings_admin_select on public.invoice_settings;
  create policy invoice_settings_admin_select
    on public.invoice_settings
    for select using (public.fn_user_role_in_org(organization_id) = 'admin' or public.fn_is_platform_admin());

  drop policy if exists invoices_admin_select on public.invoices;
  create policy invoices_admin_select
    on public.invoices
    for select using (public.fn_user_role_in_org(organization_id) = 'admin' or public.fn_is_platform_admin());

  drop policy if exists invoice_payments_admin_select on public.invoice_payments;
  create policy invoice_payments_admin_select
    on public.invoice_payments
    for select using (public.fn_user_role_in_org(organization_id) = 'admin' or public.fn_is_platform_admin());

  -- Explicit grants: Supabase stopped granting new public tables to API roles on 2026-10-30.
  revoke all on public.invoice_settings from public, anon, authenticated;
  revoke all on public.invoices from public, anon, authenticated;
  revoke all on public.invoice_payments from public, anon, authenticated;
  revoke all on public.invoice_counters from public, anon, authenticated;
  grant select on public.invoice_settings to authenticated;
  grant select on public.invoices to authenticated;
  grant select on public.invoice_payments to authenticated;
  grant all on public.invoice_settings to service_role;
  grant all on public.invoices to service_role;
  grant all on public.invoice_payments to service_role;
  grant all on public.invoice_counters to service_role;

  perform public.fn_proteger_modulo_provisionado();
end;
$f$;

revoke execute on function public.fn_invoices_provisionar() from public, anon, authenticated;
grant execute on function public.fn_invoices_provisionar() to service_role;

comment on function public.fn_invoices_provisionar() is
  'Provisions the Invoices module (ADR-0002 D2): invoice tables exist only where the module is installed. No parameter, EXECUTE only for service_role (D4); ends in fn_proteger_modulo_provisionado() (D5).';

-- The next number of an organization in a year. One UPSERT is the only source of
-- numbers, so two issues at the same moment never get the same one, and deleting
-- or voiding an invoice never frees its number. Returns null while the module is
-- not provisioned; the route turns that into an error.
create or replace function public.fn_invoices_aloca_numero(p_org uuid, p_ano integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $f$
declare
  v_numero integer;
begin
  if to_regclass('public.invoice_counters') is null or p_org is null or p_ano is null then
    return null;
  end if;
  insert into public.invoice_counters as c (organization_id, ano, ultimo)
  values (p_org, p_ano, 1)
  on conflict (organization_id, ano) do update set ultimo = c.ultimo + 1
  returning ultimo into v_numero;
  return v_numero;
end;
$f$;

revoke execute on function public.fn_invoices_aloca_numero(uuid, integer) from public, anon, authenticated;
grant execute on function public.fn_invoices_aloca_numero(uuid, integer) to service_role;
