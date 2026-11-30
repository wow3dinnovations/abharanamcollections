-- ONE-TIME CLEAN-UP of the test products that came in with "Import shop data".
-- Run shop-update-2026-11-30.sql first.
--
-- Which products: every product that came from the shop computer's import (it has a shop-computer id such as
-- PRD-000001). Products you added on this website with "Add product" have no such id and are NOT touched.
-- Bills, returns, orders, enquiries, customers and expenses are NOT deleted.
--
-- STEP 1 · LOOK FIRST. Select from "STEP 1" down to "END OF STEP 1" and press Run. It shows one line per group
--          and changes nothing.
-- STEP 2 · CLEAN UP. Select from "STEP 2" down to the end and press Run.
--   * An imported product that was never on a bill, return, order or enquiry is deleted for good
--     (with its stock and stock history), the same as the Delete button on the Products page.
--   * An imported product that is on an old bill, return, order or enquiry is switched off and its stock set to 0,
--     so the old bill stays as it was.
--   * Any product that is switched off / deleted but still had pieces in stock gets its stock set to 0.
-- After step 2, open the Dashboard and Analytics: the figures are worked out again on every page load.

-- ===================================================================================== STEP 1
with imported as (
  select p.*, exists (select 1 from public.shop_sale_items x where x.product_id = p.id)
           or exists (select 1 from public.shop_return_items x where x.product_id = p.id)
           or exists (select 1 from public.order_items x where x.product_id = p.id)
           or exists (select 1 from public.enquiry_items x where x.product_id = p.id) as used
    from public.products p where p.local_id is not null
),
cost as (select product_id, purchase_rate from public.shop_products)
select 'Imported (test) products still on' as what, count(*) as products, coalesce(sum(stock_qty), 0) as pieces,
       coalesce(sum(stock_qty * coalesce(c.purchase_rate, 0)), 0) as at_purchase_rate
  from imported i left join cost c on c.product_id = i.id where i.is_active
union all
select 'Imported products, never sold: will be deleted', count(*), coalesce(sum(stock_qty), 0),
       coalesce(sum(stock_qty * coalesce(c.purchase_rate, 0)), 0)
  from imported i left join cost c on c.product_id = i.id where not i.used
union all
select 'Imported products on old bills / orders / enquiries: will be switched off, stock 0', count(*),
       coalesce(sum(stock_qty), 0), coalesce(sum(stock_qty * coalesce(c.purchase_rate, 0)), 0)
  from imported i left join cost c on c.product_id = i.id where i.used
union all
select 'Deleted / switched-off products that still have stock: stock will be set to 0', count(distinct p.id),
       coalesce(sum(s.qty), 0), coalesce(sum(s.qty * coalesce(c.purchase_rate, 0)), 0)
  from public.products p join public.shop_stock s on s.product_id = p.id and s.qty > 0
  left join cost c on c.product_id = p.id where not p.is_active
union all
select 'Products added on this website (kept)', count(*), coalesce(sum(stock_qty), 0),
       coalesce(sum(stock_qty * coalesce(c.purchase_rate, 0)), 0)
  from public.products p left join cost c on c.product_id = p.id where p.local_id is null and p.is_active
union all
select 'Bills that have imported products on them (kept, not deleted)', count(distinct i.sale_id), sum(i.qty), sum(i.qty * i.cost)
  from public.shop_sale_items i join public.products p on p.id = i.product_id where p.local_id is not null;
-- ===================================================================================== END OF STEP 1


-- ===================================================================================== STEP 2
begin;

create temp table cleanup_used on commit drop as
select p.id from public.products p
 where p.local_id is not null
   and (exists (select 1 from public.shop_sale_items x where x.product_id = p.id)
     or exists (select 1 from public.shop_return_items x where x.product_id = p.id)
     or exists (select 1 from public.order_items x where x.product_id = p.id)
     or exists (select 1 from public.enquiry_items x where x.product_id = p.id));

-- Imported products on old bills etc.: switch off.
update public.products set is_active = false where id in (select id from cleanup_used) and is_active;

-- Imported products never used anywhere: delete (their stock, stock history and purchase details go with them).
delete from public.products where local_id is not null and id not in (select id from cleanup_used);

-- Every switched-off product: stock to 0, with a line in the stock history.
insert into public.shop_stock_moves (product_id, location_id, change, reason, note)
select s.product_id, s.location_id, -s.qty, 'adjust', 'Test data clean-up'
  from public.shop_stock s join public.products p on p.id = s.product_id
 where not p.is_active and s.qty > 0;
update public.shop_stock s set qty = 0
  from public.products p where p.id = s.product_id and not p.is_active and s.qty > 0;
update public.products set stock_qty = 0 where not is_active and stock_qty <> 0;

commit;

-- What is left (only products added on this website):
select count(*) as products_on, coalesce(sum(p.stock_qty), 0) as pieces,
       coalesce(sum(p.stock_qty * coalesce(sp.purchase_rate, 0)), 0) as stock_at_purchase_rate,
       coalesce(sum(p.stock_qty * p.price), 0) as stock_at_selling_price
  from public.products p left join public.shop_products sp on sp.product_id = p.id
 where p.is_active and p.stock_qty > 0;
