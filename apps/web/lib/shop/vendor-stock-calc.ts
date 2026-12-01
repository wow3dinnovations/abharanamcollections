// Vendor-wise stock for Analytics: every product in stock with its vendor, value and age,
// filtered, sorted and added up per vendor. Pure functions only (no database), so they can be checked on their own.

import { AGE_BUCKETS, ageBucket, PRICE_BANDS } from "@/lib/shop/analytics-calc";

export type VSProduct = {
  id: string;
  sku: string;
  name: string;
  category: string;
  vendor_id: string | null;
  price: number;
  purchase_rate: number;
  /** Total pieces in stock. */
  stock_qty: number;
  /** Purchase date, or the day it was added (YYYY-MM-DD). */
  since: string;
  rack: string;
  /** Pieces per location. */
  locations: { name: string; qty: number }[];
};

export type VSVendor = { id: string; name: string; code_no: number | null; city: string | null };

export type VSFilters = {
  /** "" = every vendor, "none" = products without a vendor, else a vendor id. */
  vendor: string;
  /** Code or name contains this. */
  q: string;
  category: string;
  /** Only the pieces at this location. */
  location: string;
  /** Index into AGE_BUCKETS, or -1 for any age. */
  age: number;
  /** Index into PRICE_BANDS, or -1 for any price. */
  price: number;
  /** Also list products with no pieces left. */
  soldOut: boolean;
};

export const SORTS = {
  code: "Product code",
  name: "Name",
  vendor: "Vendor",
  category: "Category",
  qty: "Pieces",
  rate: "Purchase rate",
  price: "Selling price",
  cost: "Stock value (purchase)",
  value: "Stock value (selling)",
  profit: "Profit if sold",
  margin: "Margin %",
  age: "Age",
} as const;
export type SortKey = keyof typeof SORTS;
export const isSort = (s: string | undefined): s is SortKey => !!s && s in SORTS;
/** Text columns start A→Z, numbers start biggest first. */
export const defaultDir = (s: SortKey) => (s === "code" || s === "name" || s === "vendor" || s === "category" ? "asc" : "desc");

export const VENDOR_SORTS = {
  cost: "Stock value (purchase)",
  value: "Stock value (selling)",
  pieces: "Pieces",
  designs: "Designs",
  profit: "Profit if sold",
  old: "Old stock (6+ months)",
  age: "Average age",
  name: "Vendor name",
  code: "Vendor no.",
} as const;
export type VendorSortKey = keyof typeof VENDOR_SORTS;
export const isVendorSort = (s: string | undefined): s is VendorSortKey => !!s && s in VENDOR_SORTS;

export type VSRow = VSProduct & {
  vendor: string;
  /** Pieces counted (all, or at the chosen location). */
  qty: number;
  cost: number;
  value: number;
  profit: number;
  /** Profit ÷ selling price, 0–1. */
  margin: number;
  days: number;
};

export type VSTotals = { designs: number; pieces: number; cost: number; value: number; profit: number; oldPieces: number; oldCost: number; avgDays: number | null };

export type VSVendorRow = VSTotals & { key: string; id: string | null; name: string; code_no: number | null; city: string | null; categories: number; share: number };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const OLD_DAYS = 180;

function totals(rows: VSRow[]): VSTotals {
  let pieces = 0, cost = 0, value = 0, oldPieces = 0, oldCost = 0, dayPieces = 0;
  for (const r of rows) {
    pieces += r.qty;
    cost += r.cost;
    value += r.value;
    dayPieces += r.days * r.qty;
    if (r.days > OLD_DAYS) {
      oldPieces += r.qty;
      oldCost += r.cost;
    }
  }
  return {
    designs: rows.filter((r) => r.qty > 0).length,
    pieces, cost: Math.round(cost), value: Math.round(value), profit: Math.round(value - cost),
    oldPieces, oldCost: Math.round(oldCost), avgDays: pieces ? Math.round(dayPieces / pieces) : null,
  };
}

function compare(s: SortKey, a: VSRow, b: VSRow) {
  switch (s) {
    case "code": return collator.compare(a.sku, b.sku);
    case "name": return collator.compare(a.name, b.name);
    case "vendor": return collator.compare(a.vendor, b.vendor);
    case "category": return collator.compare(a.category, b.category);
    case "qty": return a.qty - b.qty;
    case "rate": return a.purchase_rate - b.purchase_rate;
    case "price": return a.price - b.price;
    case "cost": return a.cost - b.cost;
    case "value": return a.value - b.value;
    case "profit": return a.profit - b.profit;
    case "margin": return a.margin - b.margin;
    case "age": return a.days - b.days;
  }
}

function compareVendor(s: VendorSortKey, a: VSVendorRow, b: VSVendorRow) {
  switch (s) {
    case "name": return collator.compare(a.name, b.name);
    case "code": return (a.code_no ?? 1e9) - (b.code_no ?? 1e9);
    case "pieces": return b.pieces - a.pieces;
    case "designs": return b.designs - a.designs;
    case "value": return b.value - a.value;
    case "profit": return b.profit - a.profit;
    case "old": return b.oldCost - a.oldCost;
    case "age": return (b.avgDays ?? -1) - (a.avgDays ?? -1);
    case "cost": return b.cost - a.cost;
  }
}

export function buildVendorStock(input: {
  products: VSProduct[];
  vendors: VSVendor[];
  today: string;
  filters: VSFilters;
  sort: SortKey;
  dir: "asc" | "desc";
  vendorSort: VendorSortKey;
}) {
  const { vendors, today, filters: f } = input;
  const vInfo = new Map(vendors.map((v) => [v.id, v]));
  const q = f.q.trim().toLowerCase();

  // Every row with its figures, before any filter (so the drop-downs list everything there is).
  const all: VSRow[] = input.products.map((p) => {
    const qty = f.location ? (p.locations.find((l) => l.name === f.location)?.qty ?? 0) : p.stock_qty;
    const cost = qty * p.purchase_rate;
    const value = qty * p.price;
    return {
      ...p,
      vendor: p.vendor_id ? (vInfo.get(p.vendor_id)?.name ?? "Unknown vendor") : "No vendor",
      qty, cost, value, profit: value - cost,
      margin: p.price > 0 ? (p.price - p.purchase_rate) / p.price : 0,
      days: Math.max(0, daysBetween(p.since, today)),
    };
  });
  const categories = [...new Set(all.map((r) => r.category))].sort(collator.compare);
  const locations = [...new Set(input.products.flatMap((p) => p.locations.map((l) => l.name)))].sort(collator.compare);

  // Every filter except the vendor: the vendor table compares vendors under the same filters.
  const base = all.filter(
    (r) =>
      (f.soldOut || r.qty > 0) &&
      (!q || r.sku.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)) &&
      (!f.category || r.category === f.category) &&
      (f.age < 0 || ageBucket(r.days) === f.age) &&
      (f.price < 0 || PRICE_BANDS.findIndex((b) => r.price <= b.max) === f.price),
  );
  const vendorKey = (r: VSRow) => r.vendor_id ?? "none";
  const rows = base.filter((r) => !f.vendor || vendorKey(r) === f.vendor);

  const sign = input.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => sign * compare(input.sort, a, b) || collator.compare(a.sku, b.sku));

  // Per vendor, including vendors with nothing in stock under these filters (they show 0).
  const byVendor = new Map<string, VSRow[]>();
  for (const v of vendors) byVendor.set(v.id, []);
  for (const r of base) {
    const k = vendorKey(r);
    if (!byVendor.has(k)) byVendor.set(k, []);
    byVendor.get(k)!.push(r);
  }
  const baseTotals = totals(base);
  const vendorRows: VSVendorRow[] = [...byVendor.entries()]
    .filter(([k, list]) => k !== "none" || list.length > 0)
    .map(([k, list]) => {
      const v = vInfo.get(k);
      const t = totals(list);
      return {
        ...t, key: k, id: k === "none" ? null : k, name: v?.name ?? (k === "none" ? "No vendor" : "Unknown vendor"),
        code_no: v?.code_no ?? null, city: v?.city ?? null,
        categories: new Set(list.filter((r) => r.qty > 0).map((r) => r.category)).size,
        share: baseTotals.cost > 0 ? t.cost / baseTotals.cost : 0,
      };
    })
    .sort((a, b) => compareVendor(input.vendorSort, a, b) || collator.compare(a.name, b.name));

  // Breakdowns of the listed products.
  const byCategory = new Map<string, VSRow[]>();
  for (const r of rows) {
    if (!byCategory.has(r.category)) byCategory.set(r.category, []);
    byCategory.get(r.category)!.push(r);
  }
  const categoryRows = [...byCategory.entries()].map(([name, list]) => ({ name, ...totals(list) })).filter((c) => c.pieces > 0).sort((a, b) => b.cost - a.cost);
  const ageRows = AGE_BUCKETS.map((label, i) => ({ label, index: i, ...totals(rows.filter((r) => ageBucket(r.days) === i)) }));
  const locationRows = locations
    .map((name) => {
      let pieces = 0, cost = 0;
      for (const r of rows) {
        const n = f.location ? (name === f.location ? r.qty : 0) : (r.locations.find((l) => l.name === name)?.qty ?? 0);
        pieces += n;
        cost += n * r.purchase_rate;
      }
      return { name, pieces, cost: Math.round(cost) };
    })
    .filter((l) => l.pieces > 0)
    .sort((a, b) => b.pieces - a.pieces);

  return { rows, totals: totals(rows), allTotals: baseTotals, vendors: vendorRows, categories, locations, categoryRows, ageRows, locationRows };
}

export type VendorStock = ReturnType<typeof buildVendorStock>;
