import "server-only";
import { requireAdmin } from "@/lib/admin";
import { AGE_BUCKETS, PRICE_BANDS } from "@/lib/shop/analytics-calc";
import { readAll } from "@/lib/shop/analytics";
import { istToday } from "@/lib/shop/server";
import {
  buildVendorStock, defaultDir, isSort, isVendorSort,
  type SortKey, type VendorSortKey, type VSFilters, type VSProduct, type VSVendor,
} from "@/lib/shop/vendor-stock-calc";

type Embedded<T> = T | T[] | null;
const one = <T,>(x: Embedded<T>) => (Array.isArray(x) ? (x[0] ?? null) : x);

/** The address-bar options of the Vendor stock tab. */
export type VSParams = { v?: string; q?: string; cat?: string; loc?: string; age?: string; price?: string; zero?: string; s?: string; d?: string; vs?: string; p?: string };

/** Reads and checks the options (anything unknown falls back to the default). */
export function readVSParams(sp: VSParams) {
  const vendor = sp.v && (sp.v === "none" || /^[0-9a-f-]{36}$/i.test(sp.v)) ? sp.v : "";
  const age = Number(sp.age);
  const price = Number(sp.price);
  const filters: VSFilters = {
    vendor,
    q: (sp.q ?? "").slice(0, 60),
    category: (sp.cat ?? "").slice(0, 100),
    location: (sp.loc ?? "").slice(0, 100),
    age: sp.age !== undefined && sp.age !== "" && Number.isInteger(age) && age >= 0 && age < AGE_BUCKETS.length ? age : -1,
    price: sp.price !== undefined && sp.price !== "" && Number.isInteger(price) && price >= 0 && price < PRICE_BANDS.length ? price : -1,
    soldOut: sp.zero === "1",
  };
  const sort: SortKey = isSort(sp.s) ? sp.s : "cost";
  const dir: "asc" | "desc" = sp.d === "asc" || sp.d === "desc" ? sp.d : defaultDir(sort);
  const vendorSort: VendorSortKey = isVendorSort(sp.vs) ? sp.vs : "cost";
  const page = Math.max(1, Math.floor(Number(sp.p)) || 1);
  return { filters, sort, dir, vendorSort, page };
}

/** Every active product with its vendor and stock per location, worked out for the Vendor stock tab. */
export async function getVendorStock(opts: ReturnType<typeof readVSParams>) {
  const { supabase } = await requireAdmin();
  const [productRows, stockRows, vendorRows] = await Promise.all([
    readAll(
      (a, b) =>
        supabase
          .from("products")
          .select("id, sku, name, price, stock_qty, added_at, categories(name), shop_products(vendor_id, purchase_rate, purchase_date, rack)")
          .eq("is_active", true)
          .order("id")
          .range(a, b),
      "vendor stock products",
    ),
    readAll(
      (a, b) => supabase.from("shop_stock").select("product_id, location_id, qty, shop_locations(name)").gt("qty", 0).order("product_id").order("location_id").range(a, b),
      "vendor stock locations",
    ),
    supabase.from("shop_vendors").select("id, name, code_no, shop_locations(name)").order("name"),
  ]);

  const locs = new Map<string, { name: string; qty: number }[]>();
  for (const s of stockRows) {
    const name = one(s.shop_locations as Embedded<{ name: string }>)?.name ?? "No location";
    if (!locs.has(s.product_id)) locs.set(s.product_id, []);
    locs.get(s.product_id)!.push({ name, qty: s.qty });
  }
  const products: VSProduct[] = productRows.map((p) => {
    const sp = one(p.shop_products as Embedded<{ vendor_id: string | null; purchase_rate: number; purchase_date: string | null; rack: string }>);
    return {
      id: p.id, sku: p.sku, name: p.name, price: Number(p.price), stock_qty: p.stock_qty ?? 0,
      category: one(p.categories as Embedded<{ name: string }>)?.name ?? "No category",
      vendor_id: sp?.vendor_id ?? null, purchase_rate: Number(sp?.purchase_rate ?? 0), rack: sp?.rack ?? "",
      since: sp?.purchase_date ?? new Date(Date.parse(p.added_at) + 5.5 * 3600 * 1000).toISOString().slice(0, 10),
      locations: locs.get(p.id) ?? [],
    };
  });
  const vendors: VSVendor[] = (vendorRows.data ?? []).map((v) => ({
    id: v.id, name: v.name, code_no: v.code_no, city: one(v.shop_locations as Embedded<{ name: string }>)?.name ?? null,
  }));

  return buildVendorStock({ products, vendors, today: istToday(), filters: opts.filters, sort: opts.sort, dir: opts.dir, vendorSort: opts.vendorSort });
}
