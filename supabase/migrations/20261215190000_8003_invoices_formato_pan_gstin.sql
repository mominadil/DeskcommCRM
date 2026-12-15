-- manifest: **Invoices, second step (Sales CRM fork): PAN, client GSTIN, invoice logo, PDF format and one continuous number series.** Redefines `public.fn_invoices_provisionar()` (same signature and grants as 8002) so it also adds `invoice_settings.vendedor_pan` (Indian PAN shape), `logo`/`logo_tipo` (PNG or JPEG as base64, about 400 KB), `formato_padrao`, and `invoices.cliente_gstin` (the CLIENT's GSTIN only: there is still no seller GST and no tax line) and `invoices.formato`, plus `unique (organization_id, numero_texto)`: numbers are now one series per organization (AM009, AM010...) instead of restarting each year, and that unique is what guarantees it. 8002's tables already exist where the module is installed, so the columns come by `alter table ... add column if not exists` inside the provisioner, and this migration runs it only where `modulos_instalados` has `invoices` active. Idempotent; mirrored in the baseline.sql appendix (this definition is the last one, so it wins).

-- ---- invoices 8003: PAN, client GSTIN, logo, format, continuous numbers (Sales CRM fork) ----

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

  -- 8003: PAN, the client's GSTIN, an invoice logo, the PDF format, and one
  -- continuous number series (AM009, AM010...), whose real guarantee is this unique.
  alter table public.invoice_settings add column if not exists vendedor_pan text
    check (vendedor_pan is null or vendedor_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');
  alter table public.invoice_settings add column if not exists logo text
    check (logo is null or octet_length(logo) <= 560000);
  alter table public.invoice_settings add column if not exists logo_tipo text
    check (logo_tipo is null or logo_tipo in ('image/png', 'image/jpeg'));
  alter table public.invoice_settings add column if not exists formato_padrao text not null default 'classic'
    check (formato_padrao in ('classic', 'detailed'));
  alter table public.invoices add column if not exists cliente_gstin text
    check (cliente_gstin is null or cliente_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
  alter table public.invoices add column if not exists formato text not null default 'classic'
    check (formato in ('classic', 'detailed'));
  create unique index if not exists invoices_org_numero_texto_idx on public.invoices (organization_id, numero_texto);

  perform public.fn_proteger_modulo_provisionado();
end;
$f$;

revoke execute on function public.fn_invoices_provisionar() from public, anon, authenticated;
grant execute on function public.fn_invoices_provisionar() to service_role;

-- Where the module is already installed, add the new columns now.
do $$
begin
  if to_regclass('public.modulos_instalados') is not null
     and exists (select 1 from public.modulos_instalados where modulo = 'invoices' and estado = 'ativo') then
    perform public.fn_invoices_provisionar();
  end if;
end;
$$;
