"use server";

import type { Json } from "@abh/db";
import { revalidatePath } from "next/cache";
import { bool, check, requireAdmin, str } from "@/lib/admin";
import { getMasters, getStoreName, getTagItems } from "@/lib/shop/server";
import { isBangleCategory, readLayout, type TagItem, type TagLayout } from "@/lib/shop/tags";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String(e.message) : String(e);
  return { ok: false, error: msg || "Something went wrong. Please try again." };
}

/** Pages that show products or stock (the website too, because price and stock show there). */
function refreshAll() {
  revalidatePath("/shop-admin", "layout");
  revalidatePath("/", "layout");
}

// ------------------------------------------------------------------------------------------ products
export type CodeSuggestion = { sku: string; based_on: string; match: string; serial: number | null };

/** Next product code: from the code scheme (IB850G) when the vendor has a number, else following the last code. */
export async function suggestCode(category: string, vendor: string, location: string, guarantee = false): Promise<CodeSuggestion> {
  const { supabase } = await requireAdmin();
  const none = { sku: "", based_on: "", match: "", serial: null };
  if (!category && !vendor) return none;
  const { data, error } = await supabase.rpc("shop_suggest_code", {
    p_category: category || undefined,
    p_vendor: vendor || undefined,
    p_location: location || undefined,
    p_guarantee: guarantee,
  });
  if (error || !data) return none;
  const r = data as { sku?: string; based_on?: string; match?: string; serial?: number | null };
  return { sku: r.sku ?? "", based_on: r.based_on ?? "", match: r.match ?? "", serial: r.serial ?? null };
}

export type ProductInput = {
  id?: string;
  sku: string;
  name: string;
  category_id: string;
  subcategory_id: string;
  vendor_id: string;
  location_id: string;
  purchase_rate: string;
  multiplier: string;
  price: string;
  mrp: string;
  opening_qty?: string;
  purchase_date: string;
  invoice_no: string;
  rack: string;
  barcode: string;
  design_number: string;
  size: string;
  colour: string;
  material: string;
  collection: string;
  description: string;
  is_active: boolean;
  /** Months of manufacturer guarantee (0 = none). Adds the G to scheme codes. */
  guarantee_months: string;
  /** The serial number when the code came from the scheme, so the next product gets the next one. */
  code_serial?: number | null;
};

export async function saveProduct(input: ProductInput): Promise<Result<{ id: string; sku: string }>> {
  try {
    const { supabase } = await requireAdmin();
    const price = Number(input.price);
    if (!Number.isFinite(price) || price < 0) return { ok: false, error: "Enter the selling price." };
    // The product name is the category name (the form no longer asks for it).
    if (!input.name?.trim() && input.category_id) {
      const { data: cat } = await supabase.from("categories").select("name").eq("id", input.category_id).maybeSingle();
      input = { ...input, name: cat?.name ?? "" };
    }
    if (!input.name?.trim()) return { ok: false, error: "Choose a category." };
    const { data, error } = await supabase.rpc("shop_save_product", { p: input as unknown as Json });
    if (error) return fail(error);
    refreshAll();
    return { ok: true, id: data as string, sku: input.sku.trim().toUpperCase() };
  } catch (e) {
    return fail(e);
  }
}

/** After the browser uploaded a photo to the catalog bucket: make it the product's main photo. */
export async function setShopPhoto(productId: string, path: string): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!path.startsWith("shop/")) return { ok: false, error: "Wrong photo path." };
    const { data: p } = check(await supabase.from("products").select("image_paths").eq("id", productId).single());
    const paths = p?.image_paths ?? [];
    // The new photo replaces the main (first) photo; other photos stay.
    check(await supabase.from("products").update({ image_paths: [path, ...paths.slice(1)] }).eq("id", productId));
    if (paths[0] && paths[0] !== path && paths[0].startsWith("shop/")) await supabase.storage.from("catalog").remove([paths[0]]);
    refreshAll();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setStock(form: FormData) {
  const { supabase } = await requireAdmin();
  const qty = Number(str(form, "qty"));
  if (!Number.isInteger(qty) || qty < 0) throw new Error("Quantity must be 0 or more.");
  check(
    await supabase.rpc("shop_set_stock", {
      p_product: str(form, "product_id"),
      p_location: str(form, "location_id"),
      p_qty: qty,
      p_note: str(form, "note"),
    }),
  );
  refreshAll();
}

/**
 * Stock page: set a product's total count (locations are not shown there). The change goes to the place the
 * product is kept (its purchase location), or where most of its pieces are; a decrease takes from the other
 * places once that one is empty.
 */
export async function setTotalStock(form: FormData) {
  const { supabase } = await requireAdmin();
  const productId = str(form, "product_id");
  const qty = Number(str(form, "qty"));
  if (!productId) throw new Error("Choose a product.");
  if (!Number.isInteger(qty) || qty < 0) throw new Error("Quantity must be 0 or more.");
  const [{ data: stock }, { data: sp }, { data: locs }] = await Promise.all([
    supabase.from("shop_stock").select("location_id, qty").eq("product_id", productId),
    supabase.from("shop_products").select("location_id").eq("product_id", productId).maybeSingle(),
    supabase.from("shop_locations").select("id, is_active").order("name"),
  ]);
  const rows = new Map((stock ?? []).map((s) => [s.location_id, s.qty]));
  const total = [...rows.values()].reduce((a, n) => a + n, 0);
  if (qty === total) return;
  const active = new Set((locs ?? []).filter((l) => l.is_active).map((l) => l.id));
  const busiest = [...rows.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const main =
    (sp?.location_id && active.has(sp.location_id) ? sp.location_id : null) ??
    (busiest && rows.get(busiest)! > 0 ? busiest : null) ??
    [...active][0] ??
    sp?.location_id ??
    null;
  if (!main) throw new Error("Add a location in Vendors & settings first.");
  const target = new Map(rows);
  if (qty > total) {
    target.set(main, (target.get(main) ?? 0) + (qty - total));
  } else {
    let less = total - qty;
    for (const loc of [main, ...[...rows.keys()].filter((l) => l !== main)]) {
      const take = Math.min(less, target.get(loc) ?? 0);
      if (take) target.set(loc, (target.get(loc) ?? 0) - take);
      less -= take;
      if (!less) break;
    }
  }
  for (const [loc, n] of target) {
    if ((rows.get(loc) ?? 0) === n) continue;
    check(await supabase.rpc("shop_set_stock", { p_product: productId, p_location: loc, p_qty: n, p_note: str(form, "note") }));
  }
  refreshAll();
}

/**
 * Delete products. One that was never on a bill, order or return is removed for good (with its photo).
 * One that was sold is only switched off with its stock set to 0, so old bills and reports keep it; it is hidden
 * from the lists and can be found with "Show deleted".
 */
export async function deleteProducts(ids: string[]): Promise<Result<{ removed: number; hidden: number }>> {
  try {
    const { supabase } = await requireAdmin();
    const list = [...new Set(ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i)))].slice(0, 500);
    if (!list.length) return { ok: false, error: "Tick the products to delete." };
    // Ids go in the web address, so look them up 100 at a time (500 at once can be too long and fail).
    const parts = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
    const used = new Set<string>();
    for (const table of ["shop_sale_items", "shop_return_items", "order_items", "enquiry_items"] as const) {
      for (const part of parts(list)) {
        const { data, error } = await supabase.from(table).select("product_id").in("product_id", part);
        if (error) return fail(error);
        for (const r of data ?? []) if (r.product_id) used.add(r.product_id);
      }
    }
    const sold = list.filter((i) => used.has(i));
    const free = list.filter((i) => !used.has(i));
    for (const id of sold) {
      const { data: stock } = check(await supabase.from("shop_stock").select("location_id, qty").eq("product_id", id).gt("qty", 0));
      for (const s of stock ?? []) {
        check(await supabase.rpc("shop_set_stock", { p_product: id, p_location: s.location_id, p_qty: 0, p_note: "Product deleted" }));
      }
    }
    for (const part of parts(sold)) check(await supabase.from("products").update({ is_active: false }).in("id", part));
    for (const part of parts(free)) {
      const { data: photos } = check(await supabase.from("products").select("image_paths").in("id", part));
      check(await supabase.from("products").delete().in("id", part));
      const paths = (photos ?? []).flatMap((p) => p.image_paths).filter((p) => p.startsWith("shop/"));
      if (paths.length) await supabase.storage.from("catalog").remove(paths);
    }
    refreshAll();
    return { ok: true, removed: free.length, hidden: sold.length };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------------------------------ billing
/** have = pieces in stock over all locations (a bill sells from wherever the piece is). */
export type BillProduct = {
  id: string;
  sku: string;
  name: string;
  price: number;
  barcode: string | null;
  have: number;
  size: string;
  /** In a Bangles category. */
  bangle: boolean;
};

/** Find a product by barcode or code (exact), else by name. */
export async function findForBill(term: string): Promise<BillProduct[]> {
  const { supabase } = await requireAdmin();
  const t = term.trim();
  if (!t) return [];
  const pick = "id, sku, name, price, size, categories(name), shop_products(barcode), shop_stock(location_id, qty)";
  const exact = await supabase.from("shop_products").select("product_id").eq("barcode", t).limit(1);
  let rows;
  if (exact.data?.length) {
    rows = (await supabase.from("products").select(pick).eq("id", exact.data[0]!.product_id)).data;
  } else {
    rows = (await supabase.from("products").select(pick).ilike("sku", t.replace(/[%_\\]/g, "")).limit(1)).data;
    if (!rows?.length) {
      const q = t.replace(/[%_,()\\]/g, " ");
      rows = (await supabase.from("products").select(pick).or(`name.ilike.%${q}%,sku.ilike.%${q}%`).order("sku").limit(12)).data;
    }
  }
  return (rows ?? []).map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name,
    price: Number(r.price),
    barcode: r.shop_products?.barcode ?? null,
    have: r.shop_stock.reduce((a, s) => a + s.qty, 0),
    size: r.size ?? "",
    bangle: isBangleCategory(r.categories?.name),
  }));
}

/** Everything needed to print these products' tags straight away (from a "Print tag" button). */
export async function tagPrintData(ids: string[]): Promise<{ items: TagItem[]; width: number; height: number; brand: string; layout: TagLayout }> {
  const [m, store, items] = await Promise.all([getMasters(), getStoreName(), getTagItems(ids)]);
  return {
    items,
    width: Number(m.settings.tag_width_mm) || 80,
    height: Number(m.settings.tag_height_mm) || 12,
    brand: store.name,
    layout: readLayout(m.settings.tag_layout),
  };
}

export type CodeHint = { id: string; sku: string; name: string; price: number; stock_qty: number };

/** Codes that start with what was typed, shortest first (IH1 -> IH12, IH13, ... IH123...). A barcode number matches too. */
export async function codeHints(input: string): Promise<CodeHint[]> {
  const { supabase } = await requireAdmin();
  const term = input.trim().toUpperCase().replace(/[^A-Z0-9_./-]/g, "").slice(0, 40);
  if (!term) return [];
  const like = term.replace(/[_\\]/g, (c) => `\\${c}`);
  const pick = "id, sku, name, price, stock_qty";
  const [byCode, byBarcode] = await Promise.all([
    supabase.from("products").select(pick).ilike("sku", `${like}%`).order("sku").limit(500),
    /^\d{4,}$/.test(term)
      ? supabase.from("shop_products").select(`products(${pick})`).eq("barcode", term).limit(1)
      : Promise.resolve({ data: [] as { products: CodeHint | null }[] }),
  ]);
  const rows = [...(byBarcode.data ?? []).map((b) => b.products).filter((p): p is CodeHint => !!p), ...(byCode.data ?? [])];
  const seen = new Set<string>();
  return rows
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .map((r) => ({ id: r.id, sku: r.sku, name: r.name, price: Number(r.price), stock_qty: r.stock_qty }))
    .sort((a, b) => Number(b.sku.toUpperCase() === term) - Number(a.sku.toUpperCase() === term) || a.sku.length - b.sku.length || a.sku.localeCompare(b.sku))
    .slice(0, 12);
}

/** Print tags page: change a product's size (bangle size) without opening it. */
export async function setProductSize(productId: string, size: string): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    check(await supabase.from("products").update({ size: size.trim().slice(0, 20) }).eq("id", productId));
    refreshAll();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export type SaleInput = {
  customer_phone: string;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  discount_type: "amount" | "percent";
  discount_value: string;
  payment_method: string;
  notes: string;
  items: { product_id: string; qty: number; price: number }[];
};

export async function createSale(input: SaleInput): Promise<Result<{ id: string; number: string }>> {
  try {
    const { supabase } = await requireAdmin();
    const { data, error } = await supabase.rpc("shop_create_sale", { p: input as unknown as Json });
    if (error) return fail(error);
    refreshAll();
    const r = data as { id: string; number: string };
    return { ok: true, id: r.id, number: r.number };
  } catch (e) {
    return fail(e);
  }
}

export type PastBill = {
  id: string;
  number: string;
  created_at: string;
  total: number;
  discount: number;
  status: string;
  payment_method: string;
  items: { sku: string; name: string; qty: number; line_total: number }[];
};
export type CustomerLookup = {
  phone: string;
  customer: { id: string; name: string; email: string; address: string; created_at: string } | null;
  bills: PastBill[];
  bill_count: number;
  total_spent: number;
};

/** Same rule as the database (shop_clean_phone): digits only, without +91 or a leading 0. */
function cleanPhone(p: string) {
  const d = p.replace(/\D/g, "");
  if (/^91\d{10}$/.test(d)) return d.slice(2);
  if (/^0\d{10}$/.test(d)) return d.slice(1);
  return d;
}

/** Billing: the customer with this phone number and their latest bills. */
export async function findCustomer(phone: string): Promise<CustomerLookup> {
  const { supabase } = await requireAdmin();
  const p = cleanPhone(phone);
  const none = { phone: p, customer: null, bills: [], bill_count: 0, total_spent: 0 };
  if (!/^\d{7,15}$/.test(p)) return none;
  const { data: c } = await supabase.from("shop_customers").select("id, name, email, address, created_at").eq("phone", p).maybeSingle();
  if (!c) return none;
  const [{ data: bills }, { data: all }] = await Promise.all([
    supabase
      .from("shop_sales")
      .select("id, number, created_at, total, discount, status, payment_method, shop_sale_items(sku, name, qty, line_total)")
      .eq("customer_id", c.id)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("shop_sales").select("total").eq("customer_id", c.id).eq("status", "paid"),
  ]);
  return {
    phone: p,
    customer: c,
    bills: (bills ?? []).map((b) => ({
      id: b.id,
      number: b.number,
      created_at: b.created_at,
      total: Number(b.total),
      discount: Number(b.discount),
      status: b.status,
      payment_method: b.payment_method,
      items: b.shop_sale_items.map((i) => ({ sku: i.sku, name: i.name, qty: i.qty, line_total: Number(i.line_total) })),
    })),
    bill_count: all?.length ?? 0,
    total_spent: (all ?? []).reduce((a, s) => a + Number(s.total), 0),
  };
}

// ------------------------------------------------------------------------------------------ setup
export async function saveVendor(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  const location_id = str(form, "location_id") || null;
  const int = (k: string, min: number, max: number) => {
    const raw = str(form, k);
    if (raw === "") return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${k === "code_no" ? "Vendor number" : "Next serial"} must be a whole number from ${min} to ${max}.`);
    return n;
  };
  let code_no = int("code_no", 0, 9999);
  // New vendor in a city: give it the next number there (8 vendors in Bangalore -> the new one is 9).
  if (!id && code_no === null && location_id) {
    const { data } = await supabase.rpc("shop_next_vendor_no", { p_location: location_id });
    code_no = typeof data === "number" ? data : null;
  }
  const next_serial = int("next_serial", 0, 999999999);
  const row = {
    name: str(form, "name").slice(0, 120),
    phone: str(form, "phone").slice(0, 40),
    // Editing a vendor never changes whether it is in use: Delete / Bring back do that.
    ...(id ? {} : { is_active: true }),
    location_id,
    code_no,
    ...(next_serial !== null ? { next_serial } : {}),
  };
  if (!row.name) throw new Error("Enter the vendor's name.");
  check(id ? await supabase.from("shop_vendors").update(row).eq("id", id) : await supabase.from("shop_vendors").insert(row));
  revalidatePath("/shop-admin", "layout");
}

/**
 * Delete a vendor. A vendor with no products is removed for good. A vendor whose products are still in the
 * shop's records is only taken off the lists, so those products, old bills and the vendor report keep its
 * name, and its number is never given to a new vendor (their codes would clash).
 */
export async function deleteVendor(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  if (!id) return;
  const { count } = check(await supabase.from("shop_products").select("product_id", { count: "exact", head: true }).eq("vendor_id", id));
  if (count) check(await supabase.from("shop_vendors").update({ is_active: false }).eq("id", id));
  else check(await supabase.from("shop_vendors").delete().eq("id", id));
  revalidatePath("/shop-admin", "layout");
}

/** Bring back a deleted vendor that still has products. */
export async function restoreVendor(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  if (!id) return;
  check(await supabase.from("shop_vendors").update({ is_active: true }).eq("id", id));
  revalidatePath("/shop-admin", "layout");
}

export async function saveLocation(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  const row = {
    name: str(form, "name").slice(0, 120),
    code: str(form, "code").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || null,
    is_active: id ? bool(form, "is_active") : true,
  };
  if (!row.name) throw new Error("Enter the location's name.");
  check(id ? await supabase.from("shop_locations").update(row).eq("id", id) : await supabase.from("shop_locations").insert(row));
  revalidatePath("/shop-admin", "layout");
}

export async function saveShopCategory(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  // Only the name is asked for. The short code is not shown any more: an existing one is kept as it is, and a
  // new category gets none, so its old-style codes use the first letters of the name (Earrings -> ABH-EAR-000001).
  const row = {
    name: str(form, "name").slice(0, 80),
    ...(id ? {} : { is_active: true }),
  };
  if (!row.name) throw new Error("Enter the category name.");
  if (!id) {
    const { data: cats } = check(await supabase.from("categories").select("name"));
    if ((cats ?? []).some((c) => c.name.trim().toLowerCase() === row.name.trim().toLowerCase())) {
      throw new Error(`A category called ${row.name} is already there.`);
    }
  }
  check(id ? await supabase.from("categories").update(row).eq("id", id) : await supabase.from("categories").insert({ ...row, slug: "" }));
  refreshAll();
}

/**
 * Add a category straight from the Add product page. A category with the same name is reused (and turned on
 * if it was off) instead of making a second one.
 */
export async function addCategory(name: string): Promise<Result<{ id: string; name: string }>> {
  try {
    const { supabase } = await requireAdmin();
    const clean = name.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!clean) return { ok: false, error: "Enter the category name." };
    const { data: cats } = check(await supabase.from("categories").select("id, name, is_active"));
    const same = (cats ?? []).find((c) => c.name.trim().toLowerCase() === clean.toLowerCase());
    if (same?.is_active) return { ok: true, id: same.id, name: same.name };
    let added = same ? { id: same.id, name: same.name } : null;
    if (same) {
      check(await supabase.from("categories").update({ is_active: true }).eq("id", same.id));
    } else {
      added = check(await supabase.from("categories").insert({ name: clean, slug: "", is_active: true }).select("id, name").single()).data;
    }
    if (!added) return { ok: false, error: "The category was not added. Please try again." };
    refreshAll();
    return { ok: true, ...added };
  } catch (e) {
    return fail(e);
  }
}

/** Turn a category that was switched off back on (only shown for categories that are off). */
export async function enableShopCategory(form: FormData) {
  const { supabase } = await requireAdmin();
  const id = str(form, "id");
  if (!id) return;
  check(await supabase.from("categories").update({ is_active: true }).eq("id", id));
  refreshAll();
}

export async function saveShopSettings(form: FormData) {
  const { supabase } = await requireAdmin();
  const num = (k: string, min: number, max: number) => {
    const n = Number(str(form, k));
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${k.replaceAll("_", " ")} must be between ${min} and ${max}.`);
    return n;
  };
  check(
    await supabase
      .from("shop_settings")
      .update({
        default_multiplier: num("default_multiplier", 0.1, 100),
        tag_width_mm: num("tag_width_mm", 10, 120),
        tag_height_mm: num("tag_height_mm", 8, 120),
        bill_footer: str(form, "bill_footer").slice(0, 300),
      })
      .eq("id", 1),
  );
  revalidatePath("/shop-admin", "layout");
}

/** How product codes are made, and the shop serial number. */
export async function saveCodeSettings(form: FormData) {
  const { supabase } = await requireAdmin();
  const letters = (k: string) => str(form, k).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  const whole = (k: string, label: string, min: number, max: number) => {
    const n = Number(str(form, k));
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    return n;
  };
  const pattern = str(form, "code_pattern").toUpperCase().replace(/\s+/g, "");
  if (!pattern.includes("{SERIAL}")) throw new Error("The code pattern must have {SERIAL} in it.");
  if (pattern.length > 60 || /[^A-Z0-9{}_./-]/.test(pattern)) throw new Error("The code pattern can only have letters, numbers, - _ . / and the {PARTS}.");
  const unknown = (pattern.match(/\{[^}]*\}/g) ?? []).filter((t) => !["{TYPE}", "{LOC}", "{VENDOR}", "{SERIAL}", "{G}"].includes(t));
  if (unknown.length) throw new Error(`Unknown part ${unknown[0]} in the code pattern.`);
  check(
    await supabase
      .from("shop_settings")
      .update({
        code_pattern: pattern,
        code_type: letters("code_type"),
        guarantee_letter: letters("guarantee_letter"),
        guarantee_months: whole("guarantee_months", "Guarantee months", 0, 120),
        serial_scope: str(form, "serial_scope") === "shop" ? "shop" : "vendor",
        next_serial: whole("next_serial", "Shop serial number", 0, 999999999),
        serial_digits: whole("serial_digits", "Serial digits", 0, 9),
      })
      .eq("id", 1),
  );
  revalidatePath("/shop-admin", "layout");
}

/** Tag size and layout (positions, offsets, lines) are changed on the print page. */
export async function saveTagLayout(width: number, height: number, layout: unknown): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!(width >= 10 && width <= 120 && height >= 8 && height <= 120)) return { ok: false, error: "Tag size out of range." };
    const clean = readLayout(layout);
    check(
      await supabase
        .from("shop_settings")
        .update({ tag_width_mm: width, tag_height_mm: height, tag_layout: clean as unknown as Json })
        .eq("id", 1),
    );
    revalidatePath("/shop-admin/tags");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------------------------------ import
export type ImportCounts = {
  categories: number;
  subcategories: number;
  vendors: number;
  locations: number;
  products: number;
  skipped: number;
  skipped_codes: string[];
};

/** One part of the shop computer's data (the browser sends products in parts of a few hundred). */
export async function importChunk(payload: Record<string, unknown[]>): Promise<Result<{ counts: ImportCounts }>> {
  try {
    const { supabase } = await requireAdmin();
    const { data, error } = await supabase.rpc("shop_import", { p: payload as unknown as Json });
    if (error) return fail(error);
    // Products the file marks as deleted are switched off here too (stock 0), so they leave every report.
    if (Array.isArray(payload.products) && payload.products.length) {
      const gone = await supabase.rpc("shop_import_remove_deleted", { p: { products: payload.products } as unknown as Json });
      if (gone.error) console.error("import: switching off deleted products:", gone.error.message);
    }
    return { ok: true, counts: data as unknown as ImportCounts };
  } catch (e) {
    return fail(e);
  }
}

export async function importDone() {
  await requireAdmin();
  refreshAll();
}

/** Product id for each code, and whether it already has a photo (for matching photos named <code>.jpg). */
export async function productIdsForCodes(codes: string[]): Promise<Record<string, { id: string; hasPhoto: boolean }>> {
  const { supabase } = await requireAdmin();
  const out: Record<string, { id: string; hasPhoto: boolean }> = {};
  for (let i = 0; i < codes.length; i += 200) {
    const part = codes.slice(i, i + 200).map((c) => c.toUpperCase());
    const { data } = await supabase.from("products").select("id, sku, image_paths").in("sku", part);
    for (const r of data ?? []) out[r.sku.toUpperCase()] = { id: r.id, hasPhoto: r.image_paths.length > 0 };
  }
  return out;
}

// ------------------------------------------------------------------------------------------ expenses
const EXPENSE_CATS = ["rent", "electricity", "bills", "donation", "salary", "transport", "maintenance", "marketing", "supplies", "other"];

export async function addExpense(form: FormData) {
  const { supabase } = await requireAdmin();
  const amount = Number(str(form, "amount"));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter the amount.");
  const category = str(form, "category");
  if (!EXPENSE_CATS.includes(category)) throw new Error("Choose what the expense is for.");
  const spent_on = str(form, "spent_on");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spent_on)) throw new Error("Choose the date.");
  const paid_by = ["cash", "upi", "card", "bank"].includes(str(form, "paid_by")) ? str(form, "paid_by") : "cash";
  check(
    await supabase.from("shop_expenses").insert({
      spent_on,
      category,
      amount: Math.round(amount * 100) / 100,
      paid_by,
      note: str(form, "note").slice(0, 300),
      location_id: str(form, "location_id") || null,
    }),
  );
  revalidatePath("/shop-admin", "layout");
}

export async function deleteExpense(form: FormData) {
  const { supabase } = await requireAdmin();
  check(await supabase.from("shop_expenses").delete().eq("id", str(form, "id")));
  revalidatePath("/shop-admin", "layout");
}

// ------------------------------------------------------------------------------------------ returns
export type ReturnInput = {
  sale_id: string;
  kind: "return" | "cancel";
  reason: string;
  location_id: string;
  items: { sale_item_id: number; qty: number }[];
};

/** A return or cancellation request. Stock changes only when it is approved. */
export async function requestReturn(input: ReturnInput): Promise<Result<{ number: string }>> {
  try {
    const { supabase } = await requireAdmin();
    const { data, error } = await supabase.rpc("shop_request_return", { p: input as unknown as Json });
    if (error) return fail(error);
    revalidatePath("/shop-admin", "layout");
    return { ok: true, number: (data as { number: string }).number };
  } catch (e) {
    return fail(e);
  }
}

export async function decideReturn(form: FormData) {
  const { supabase } = await requireAdmin();
  check(
    await supabase.rpc("shop_decide_return", {
      p_return: str(form, "id"),
      p_approve: str(form, "decision") === "approve",
      p_note: str(form, "note").slice(0, 300),
    }),
  );
  refreshAll();
}
