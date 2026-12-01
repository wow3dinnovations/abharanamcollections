begin;
select plan(4);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a7', 'owner7@test.local');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a7';
select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a7","role":"authenticated"}', true);

insert into public.categories (id, name, code) values ('10000000-0000-0000-0000-000000000077', 'Live Test', 'LT');
insert into public.shop_locations (id, name, code) values ('30000000-0000-0000-0000-000000000077', 'Live Loc', 'L');
select public.shop_save_product(jsonb_build_object('sku', 'LIVE1', 'name', 'On', 'category_id', '10000000-0000-0000-0000-000000000077',
  'location_id', '30000000-0000-0000-0000-000000000077', 'purchase_rate', 100, 'price', 300, 'opening_qty', 2));
select public.shop_save_product(jsonb_build_object('sku', 'LIVE2', 'name', 'Off', 'category_id', '10000000-0000-0000-0000-000000000077',
  'location_id', '30000000-0000-0000-0000-000000000077', 'purchase_rate', 50, 'price', 100, 'opening_qty', 10));
update public.products set is_active = false where sku = 'LIVE2';

select is((public.shop_summary()->>'cost')::numeric,
  (select coalesce(sum(p.stock_qty * sp.purchase_rate), 0) from public.products p join public.shop_products sp on sp.product_id = p.id where p.is_active),
  'dashboard stock at purchase rate leaves out switched-off products');
select is((public.shop_report((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, 'total') -> 0 ->> 'purchases')::numeric
            - (select coalesce(sum(m.change * sp.purchase_rate), 0) from public.shop_stock_moves m join public.products p on p.id = m.product_id
                 join public.shop_products sp on sp.product_id = p.id where m.reason = 'opening' and p.is_active), 0::numeric,
  'stock bought leaves out switched-off products');

select public.shop_import('{"products":[{"id":"PRD-LIVE3","sku":"LIVE3","name":"Imported","purchase_rate":10,"selling_price":20,"stock":{"LOC-LIVE":3}}]}'::jsonb);
select is(public.shop_import_remove_deleted('{"products":[{"id":"PRD-LIVE3","status":"deleted"}]}'), 1, 'deleted in the file');
select is((select stock_qty from public.products where sku = 'LIVE3' and not is_active), 0, 'switched off with stock 0');

select * from finish();
rollback;
