import { getVendorStock, readVSParams, type VSParams } from "@/lib/shop/vendor-stock";
import { istToday } from "@/lib/shop/server";
import { getSessionProfile } from "@/lib/supabase/server";

const cell = (v: string | number) => {
  const s = String(v);
  // Quote text with commas or quotes; a leading = + - @ is made plain text so Excel doesn't run it as a formula.
  const safe = /^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The Vendor stock list (same filters and order as on screen) as a CSV file that opens in Excel. */
export async function GET(req: Request) {
  const session = await getSessionProfile();
  if (!session?.isAdmin) return new Response("Not found", { status: 404 });
  const sp = Object.fromEntries(new URL(req.url).searchParams) as VSParams;
  const d = await getVendorStock(readVSParams(sp));
  const head = ["Code", "Name", "Vendor", "Category", "Locations", "Rack", "Pieces", "Purchase rate", "Selling price", "Value at purchase rate", "Value at selling price", "Profit if sold", "Margin %", "Purchase date", "Age (days)"];
  const lines = [
    head.join(","),
    ...d.rows.map((r) =>
      [
        r.sku, r.name, r.vendor, r.category, r.locations.map((l) => `${l.name} ${l.qty}`).join("; "), r.rack, r.qty,
        r.purchase_rate, r.price, Math.round(r.cost), Math.round(r.value), Math.round(r.profit), Math.round(r.margin * 100), r.since, r.days,
      ].map(cell).join(","),
    ),
  ];
  const who = d.rows.length && sp.v ? `-${(d.vendors.find((v) => v.key === sp.v)?.name ?? "vendor").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}` : "";
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="abharanam-stock${who}-${istToday()}.csv"`,
      "cache-control": "no-store",
    },
  });
}
