-- Daily counter tracker (the "Daily Counter Tracker" Excel sheet, now in Analytics → Daily tracker).
--
--   * shop_daily_counter: one line per day, typed at the counter: who was on the counter, number of bills,
--     gross sale, returns, discount and remarks. Net sale = gross − returns − discount (worked out on the page).
--   * shop_month_plan: per month, the sales target, the average gross margin % and the profit the owner wants.
--     The page works out break-even sales, the sales needed for the profit, what is left and the daily run-rate.
--   * Two more expense types for the Expenses page: marketing (Instagram promotions...) and shop supplies
--     (water, cleaning, covers...). Month expenses on the tracker come from the Expenses page.
--   * The days, targets and September / October expenses already in the Excel sheet are copied in, so the
--     tracker continues from where the sheet stopped. Days already on the site are left as they are.
--
-- Running it twice does no harm.

-- ---------------------------------------------------------------------------------------------- tables
create table if not exists public.shop_daily_counter (
  day         date primary key,
  staff       text not null default '' check (length(staff) <= 60),
  bills       int not null default 0 check (bills >= 0),
  gross       numeric(12, 2) not null default 0 check (gross >= 0),
  returns     numeric(12, 2) not null default 0 check (returns >= 0),
  discount    numeric(12, 2) not null default 0 check (discount >= 0),
  remarks     text not null default '' check (length(remarks) <= 500),
  updated_by  uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.shop_month_plan (
  month           date primary key check (extract(day from month) = 1),   -- first day of the month
  sales_target    numeric(12, 2) not null default 0 check (sales_target >= 0),
  margin_pct      numeric(5, 2) not null default 0 check (margin_pct between 0 and 100),
  desired_profit  numeric(12, 2) not null default 0 check (desired_profit >= 0),
  updated_at      timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['shop_daily_counter', 'shop_month_plan'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated '
                   'using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------- expense types
alter table public.shop_expenses drop constraint if exists shop_expenses_category_check;
alter table public.shop_expenses add constraint shop_expenses_category_check
  check (category in ('rent', 'electricity', 'bills', 'donation', 'salary', 'transport', 'maintenance',
                      'marketing', 'supplies', 'other'));

-- ---------------------------------------------------------------------------------------------- from the Excel sheet
insert into public.shop_daily_counter (day, staff, bills, gross, returns, discount, remarks) values
  ('2026-09-06', 'Suresh', 52, 52000, 0, 0, ''),
  ('2026-09-07', 'Suresh', 12, 14000, 0, 0, ''),
  ('2026-09-08', 'Yamini', 11, 10536, 0, 0, ''),
  ('2026-09-09', 'Yamini', 7, 5987, 0, 0, ''),
  ('2026-09-10', 'Yamini', 4, 2711, 0, 0, ''),
  ('2026-09-11', 'Yamini', 6, 7274, 0, 0, ''),
  ('2026-09-12', 'Suresh', 12, 15700, 260, 0, ''),
  ('2026-09-17', 'Yamini', 3, 2880, 0, 0, ''),
  ('2026-09-18', 'Yamini', 3, 1490, 0, 0, '190 to be paid by sureka'),
  ('2026-09-19', 'Yamini', 4, 1008, 0, 0, ''),
  ('2026-09-20', 'Yamini', 1, 900, 0, 0, ''),
  ('2026-09-21', 'Yamini', 4, 5699, 0, 0, ''),
  ('2026-09-22', 'Yamini', 8, 22180, 0, 0, '2300 shop expences frames,bill book water, Water 25rs'),
  ('2026-09-23', 'Yamini', 2, 1110, 0, 0, ''),
  ('2026-09-24', 'Yamini', 4, 5420, 0, 0, '150 for anadhanam, Logo fixing 200'),
  ('2026-09-25', 'Yamini', 3, 5000, 0, 0, '1200 for hijras'),
  ('2026-09-26', 'Yamini', 1, 1100, 0, 0, ''),
  ('2026-09-27', 'Yamini', 1, 300, 0, 0, ''),
  ('2026-09-28', 'Yamini', 1, 5700, 0, 0, ''),
  ('2026-09-29', 'Yamini', 3, 8280, 0, 0, 'Harshitha 1800 paid on 05|10|2026'),
  ('2026-09-30', 'Yamini', 1, 320, 0, 0, ''),
  ('2026-10-01', 'Yamini', 2, 470, 0, 0, ''),
  ('2026-10-02', 'Yamini', 6, 6480, 0, 0, ''),
  ('2026-10-03', 'Yamini', 2, 919, 0, 0, ''),
  ('2026-10-05', 'Yamini', 1, 1650, 0, 0, 'Watchman 300, 50 for muncipality,25 ruppes water'),
  ('2026-10-06', 'Yamini', 3, 3500, 0, 0, '150 for AC delivery'),
  ('2026-10-07', 'Suresh', 3, 4580, 0, 0, ''),
  ('2026-10-08', 'Suresh', 1, 350, 0, 0, ''),
  ('2026-10-10', 'Geetha', 1, 2700, 0, 0, ''),
  ('2026-10-11', 'Geetha', 3, 2030, 0, 0, ''),
  ('2026-10-12', 'Suresh', 5, 3900, 0, 0, ''),
  ('2026-10-13', 'Yamini', 4, 4090, 0, 0, '438 Vmart bill'),
  ('2026-10-14', 'Yamini', 1, 250, 0, 0, ''),
  ('2026-10-16', 'Yamini', 1, 1470, 0, 0, 'FLOOR CLEANER 5LITRES -- 200 RUPEES'),
  ('2026-10-17', 'Yamini', 2, 3590, 0, 0, 'Muncipality 100rs'),
  ('2026-10-18', 'Yamini', 4, 8400, 0, 0, ''),
  ('2026-10-19', 'Yamini', 6, 4819, 0, 0, ''),
  ('2026-10-20', 'Yamini', 1, 719, 0, 0, ''),
  ('2026-10-21', 'Yamini', 6, 7800, 0, 0, ''),
  ('2026-10-22', 'Yamini', 1, 138, 0, 0, '2700 Covers for jewellery  15860 display stand'),
  ('2026-10-23', 'Yamini', 5, 5884, 0, 0, ''),
  ('2026-10-24', 'Yamini', 7, 9640, 0, 0, '620 Pending from jyothi reseller pending'),
  ('2026-10-25', 'Suresh', 4, 4070, 0, 0, ''),
  ('2026-10-26', 'Yamini', 1, 310, 0, 0, ''),
  ('2026-10-27', 'Yamini', 0, 0, 0, 0, ''),
  ('2026-10-28', 'Yamini', 0, 0, 0, 0, ''),
  ('2026-10-29', 'Yamini', 10, 7065, 0, 0, ''),
  ('2026-10-30', 'Yamini', 2, 1470, 0, 0, ''),
  ('2026-10-31', 'Yamini', 6, 6269, 0, 0, ''),
  ('2026-11-01', 'Yamini', 0, 0, 0, 0, ''),
  ('2026-11-02', 'Yamini', 1, 1750, 0, 0, ''),
  ('2026-11-03', 'Yamini', 3, 5790, 0, 0, ''),
  ('2026-11-04', 'Yamini', 3, 2150, 0, 0, ''),
  ('2026-11-05', 'Yamini', 2, 2370, 0, 0, ''),
  ('2026-11-06', 'Yamini', 10, 7367, 0, 0, '148 Pending from geetha, 1250 Paid for insta promotion'),
  ('2026-11-07', 'Yamini', 1, 1000, 0, 0, '26000 rent, 2526 power bill, 2000 insta video'),
  ('2026-11-08', 'Yamini', 1, 400, 0, 0, 'Water and glass 50'),
  ('2026-11-09', 'Yamini', 3, 7630, 0, 0, ''),
  ('2026-11-10', 'Yamini', 5, 3090, 0, 0, ''),
  ('2026-11-11', 'Yamini', 1, 300, 0, 0, ''),
  ('2026-11-12', 'Yamini', 5, 7525, 0, 0, ''),
  ('2026-11-13', 'Yamini', 5, 4150, 0, 0, ''),
  ('2026-11-14', 'Yamini', 1, 450, 0, 0, ''),
  ('2026-11-15', 'Yamini', 1, 150, 0, 0, ''),
  ('2026-11-16', 'Yamini', 3, 10577, 0, 0, ''),
  ('2026-11-17', 'Yamini', 3, 1070, 0, 0, ''),
  ('2026-11-18', 'Yamini', 0, 0, 0, 0, ''),
  ('2026-11-19', 'Yamini', 2, 1899, 0, 0, ''),
  ('2026-11-20', 'Yamini', 2, 1050, 0, 0, ''),
  ('2026-11-21', 'Yamini', 2, 1050, 0, 0, ''),
  ('2026-11-22', 'Yamini', 0, 0, 0, 0, ''),
  ('2026-11-23', 'Yamini', 4, 2540, 0, 0, ''),
  ('2026-11-24', 'Yamini', 2, 4915, 0, 0, ''),
  ('2026-11-25', 'Yamini', 3, 1700, 0, 0, ''),
  ('2026-11-26', 'Suresh', 1, 300, 0, 0, ''),
  ('2026-11-27', 'Suresh', 2, 540, 0, 0, ''),
  ('2026-11-28', 'Suresh', 1, 1300, 0, 0, ''),
  ('2026-12-01', 'Yamini', 4, 1285, 0, 0, '')

on conflict (day) do nothing;

-- Profit & Targets / Monthly Summary sheets: September and October were filled in.
insert into public.shop_month_plan (month, sales_target, margin_pct, desired_profit) values
  ('2026-09-01', 100000, 50, 100000),
  ('2026-10-01', 0, 50, 100000)
on conflict (month) do nothing;

-- Monthly expenses typed in the sheet, only for a month that has no expenses on the site yet.
insert into public.shop_expenses (spent_on, category, amount, note)
select v.spent_on::date, v.category, v.amount, v.note
  from (values
    ('2026-09-01', 'rent', 26000, 'September rent (from the daily tracker sheet)'),
    ('2026-09-01', 'electricity', 2000, 'September electricity (from the daily tracker sheet)'),
    ('2026-09-01', 'supplies', 3850, 'September shop expenses (from the daily tracker sheet)'),
    ('2026-10-01', 'rent', 26000, 'October rent (from the daily tracker sheet)'),
    ('2026-10-01', 'electricity', 1261, 'October electricity (from the daily tracker sheet)'),
    ('2026-10-01', 'supplies', 350, 'October shop expenses (from the daily tracker sheet)')
  ) as v (spent_on, category, amount, note)
 where not exists (
   select 1 from public.shop_expenses e
    where date_trunc('month', e.spent_on) = date_trunc('month', v.spent_on::date)
 );
