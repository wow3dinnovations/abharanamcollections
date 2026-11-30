-- Stock and purchase figures count only the products that are in the shop now.
--
-- Before: the dashboard's "Stock now" (pieces, at purchase rate, at selling price) added up every stock row,
-- including products that were deleted / switched off but still had pieces recorded; and "Stock bought" in the
-- reports kept counting the opening stock of deleted products. Analytics, stock age and the vendor pages
-- already counted only products that are on, so the dashboard and Analytics could disagree.
-- Now: every stock figure counts products that are on (not deleted), from the same stock number the Stock page and
-- Analytics use. Nothing is stored in advance: the numbers are worked out every time a page opens, so adding,
-- editing, deleting or importing products shows up straight away.
--
-- Import: a product marked deleted in the shop computer's file is now switched off online too (stock set to 0),
-- instead of staying as it was.

-- ---------------------------------------------------------------------------------------------- dashboard
create or replace function public.shop_summary()
returns jsonb
language plpgsql
stable
as $$
declare
  out jsonb;
  day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  perform public.shop_require_admin();
  select jsonb_build_object(
    'products', (select count(*) from public.products where is_active),
    'units', coalesce((select sum(p.stock_qty) from public.products p where p.is_active and p.stock_qty > 0), 0),
    'cost', coalesce((select sum(p.stock_qty * coalesce(sp.purchase_rate, 0))
                        from public.products p left join public.shop_products sp on sp.product_id = p.id
                       where p.is_active and p.stock_qty > 0), 0),
    'value', coalesce((select sum(p.stock_qty * p.price) from public.products p where p.is_active and p.stock_qty > 0), 0),
    'sales_today', coalesce((select sum(total) from public.shop_sales where status = 'paid' and created_at >= day_start), 0),
    'bills_today', (select count(*) from public.shop_sales where status = 'paid' and created_at >= day_start)
  ) into out;
  return out;
end;
$$;

-- ---------------------------------------------------------------------------------------------- reports
-- Same as before, except "purchases" (stock bought) counts only products that are still in the shop.
create or replace function public.shop_report(p_from date, p_to date, p_by text default 'day')
returns jsonb
language plpgsql
stable
as $$
declare out jsonb;
begin
  perform public.shop_require_admin();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a from and to date.'; end if;
  if p_by not in ('day', 'month', 'total') then raise exception 'Unknown report.'; end if;
  if p_by = 'day' and p_to - p_from > 400 then raise exception 'Day-wise report: choose up to 400 days.'; end if;
  if p_to - p_from > 3700 then raise exception 'Choose up to 10 years.'; end if;

  with periods as (
    select g::date as k
      from generate_series(case p_by when 'month' then date_trunc('month', p_from) else p_from end::timestamp,
                           case p_by when 'total' then p_from else p_to end::timestamp,
                           case p_by when 'month' then interval '1 month' else interval '1 day' end) g
  ),
  sales as (
    select (s.created_at at time zone 'Asia/Kolkata')::date as d, s.id, s.subtotal, s.discount, s.total
      from public.shop_sales s
     where s.status = 'paid'
       and s.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
       and s.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
  ),
  sale_k as (
    select case p_by when 'month' then date_trunc('month', d)::date when 'total' then p_from else d end as k,
           count(*) as bills, sum(subtotal) as gross, sum(discount) as discount, sum(total) as sales
      from sales group by 1
  ),
  item_k as (
    select case p_by when 'month' then date_trunc('month', s.d)::date when 'total' then p_from else s.d end as k,
           sum(i.qty) as items, sum(i.qty * i.cost) as cost
      from sales s join public.shop_sale_items i on i.sale_id = s.id
     group by 1
  ),
  ret as (
    select (r.decided_at at time zone 'Asia/Kolkata')::date as d, r.id, r.amount
      from public.shop_returns r
     where r.kind = 'return' and r.status = 'approved'
       and r.decided_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
       and r.decided_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
  ),
  ret_k as (
    select case p_by when 'month' then date_trunc('month', r.d)::date when 'total' then p_from else r.d end as k,
           sum(r.amount) as returns,
           sum((select coalesce(sum(ri.qty), 0) from public.shop_return_items ri where ri.return_id = r.id)) as returned_items,
           sum((select coalesce(sum(ri.qty * ri.cost), 0) from public.shop_return_items ri where ri.return_id = r.id)) as return_cost
      from ret r group by 1
  ),
  exp_k as (
    select case p_by when 'month' then date_trunc('month', e.spent_on)::date when 'total' then p_from else e.spent_on end as k,
           sum(e.amount) as expenses
      from public.shop_expenses e
     where e.spent_on between p_from and p_to
     group by 1
  ),
  buy_k as (
    select case p_by when 'month' then date_trunc('month', d)::date when 'total' then p_from else d end as k,
           sum(amount) as purchases
      from (select (m.created_at at time zone 'Asia/Kolkata')::date as d, m.change * coalesce(sp.purchase_rate, 0) as amount
              from public.shop_stock_moves m
              join public.products p on p.id = m.product_id and p.is_active
              left join public.shop_products sp on sp.product_id = m.product_id
             where m.reason = 'opening'
               and m.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
               and m.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')) x
     group by 1
  ),
  all_rows as (
    select p.k,
           coalesce(s.bills, 0) as bills, coalesce(i.items, 0) as items,
           coalesce(s.gross, 0) as gross, coalesce(s.discount, 0) as discount, coalesce(s.sales, 0) as sales,
           coalesce(r.returns, 0) as returns, coalesce(r.returned_items, 0) as returned_items,
           coalesce(i.cost, 0) - coalesce(r.return_cost, 0) as cost,
           coalesce(e.expenses, 0) as expenses, coalesce(b.purchases, 0) as purchases
      from periods p
      left join sale_k s on s.k = p.k
      left join item_k i on i.k = p.k
      left join ret_k r on r.k = p.k
      left join exp_k e on e.k = p.k
      left join buy_k b on b.k = p.k
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', k, 'bills', bills, 'items', items, 'gross', gross, 'discount', discount, 'sales', sales,
           'returns', returns, 'returned_items', returned_items, 'net_sales', sales - returns, 'cost', cost,
           'gross_profit', sales - returns - cost, 'expenses', expenses,
           'net_profit', sales - returns - cost - expenses, 'purchases', purchases) order by k), '[]'::jsonb)
    into out
    from all_rows;
  return out;
end;
$$;

-- ---------------------------------------------------------------------------------------------- import
-- Runs after shop_import: products the file marks as deleted are switched off online with their stock set to 0.
create or replace function public.shop_import_remove_deleted(p jsonb)
returns int
language plpgsql
as $$
declare
  n int := 0;
  pid uuid;
  s record;
begin
  perform public.shop_require_admin();
  for pid in
    select pr.id from public.products pr
      join jsonb_array_elements(coalesce(p->'products', '[]')) e on pr.local_id = e->>'id'
     where coalesce(e->>'status', 'active') = 'deleted' and pr.local_id is not null
  loop
    for s in select location_id, qty from public.shop_stock where product_id = pid and qty > 0 loop
      update public.shop_stock set qty = 0 where product_id = pid and location_id = s.location_id;
      insert into public.shop_stock_moves (product_id, location_id, change, reason, note)
      values (pid, s.location_id, -s.qty, 'adjust', 'Deleted in the shop computer');
    end loop;
    update public.products set is_active = false where id = pid and is_active;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.shop_import_remove_deleted(jsonb) from public, anon;
grant execute on function public.shop_import_remove_deleted(jsonb) to authenticated;
