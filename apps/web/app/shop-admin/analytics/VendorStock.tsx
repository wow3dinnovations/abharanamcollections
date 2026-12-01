import { rupees } from "@abh/core";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, Button, Card, Field, Input, Select } from "@/components/admin/ui";
import { PrintButton } from "@/components/shop/BillTools";
import { BarList } from "@/components/shop/Charts";
import { Stat } from "@/components/shop/Stats";
import { AGE_BUCKETS, PRICE_BANDS } from "@/lib/shop/analytics-calc";
import { getVendorStock, readVSParams, type VSParams } from "@/lib/shop/vendor-stock";
import { defaultDir, SORTS, VENDOR_SORTS, type SortKey, type VendorSortKey, type VendorStock as VendorStockData, type VSRow } from "@/lib/shop/vendor-stock-calc";

const PAGE = 100;
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "–");

/** 45 -> "1 m 15 d", 400 -> "1 y 1 m". */
function ageText(days: number) {
  if (days < 31) return `${days} d`;
  const y = Math.floor(days / 365), mo = Math.floor((days % 365) / 30), d = (days % 365) % 30;
  return y ? `${y} y${mo ? ` ${mo} m` : ""}` : `${mo} m${d ? ` ${d} d` : ""}`;
}
const ageTone = (days: number) => (days > 180 ? "font-medium text-red-700" : days > 90 ? "text-amber-700" : "");

/** The "Vendor stock" tab of Analytics: stock as of now, overall or for one vendor, with filters and sorting. */
export async function VendorStock({ sp, tabs }: { sp: VSParams; tabs: ReactNode }) {
  const opts = readVSParams(sp);
  return <VendorStockView sp={sp} tabs={tabs} opts={opts} d={await getVendorStock(opts)} />;
}

export function VendorStockView({ sp, tabs, opts, d }: { sp: VSParams; tabs: ReactNode; opts: ReturnType<typeof readVSParams>; d: VendorStockData }) {
  const { filters: f, sort, dir, vendorSort } = opts;

  // Address-bar options as they are now, so every link keeps the other choices.
  const current: Record<string, string> = {};
  if (f.vendor) current.v = f.vendor;
  if (f.q) current.q = f.q;
  if (f.category) current.cat = f.category;
  if (f.location) current.loc = f.location;
  if (f.age >= 0) current.age = String(f.age);
  if (f.price >= 0) current.price = String(f.price);
  if (f.soldOut) current.zero = "1";
  if (sort !== "cost") current.s = sort;
  if (dir !== defaultDir(sort)) current.d = dir;
  if (vendorSort !== "cost") current.vs = vendorSort;
  const href = (o: Record<string, string | undefined>, base = "/shop-admin/analytics") => {
    const q: Record<string, string> = { view: "vstock", ...current };
    delete q.p;
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined || v === "") delete q[k];
      else q[k] = v;
    }
    return `${base}?${new URLSearchParams(q)}`;
  };
  const csv = href({}, "/shop-admin/analytics/stock-csv").replace("view=vstock&", "");

  const pages = Math.max(1, Math.ceil(d.rows.length / PAGE));
  const page = Math.min(opts.page, pages);
  const shown = d.rows.slice((page - 1) * PAGE, page * PAGE);
  const t = d.totals;
  const selected = f.vendor ? d.vendors.find((v) => v.key === f.vendor) : undefined;
  const filtered = !!(f.q || f.category || f.location || f.age >= 0 || f.price >= 0);

  // A column header that sorts the product list; clicking the sorted column turns the order round.
  const sortHead = (key: SortKey, label: string, right = true) => {
    const on = sort === key;
    const next = on ? (dir === "asc" ? "desc" : "asc") : defaultDir(key);
    return (
      <th className={`px-2 py-2 font-medium ${right ? "text-right" : "text-left"}`}>
        <Link href={href({ s: key === "cost" ? undefined : key, d: next === defaultDir(key) ? undefined : next })} className={`underline-offset-2 hover:underline ${on ? "text-maroon" : ""}`}>
          {label}{on ? (dir === "asc" ? " ↑" : " ↓") : ""}
        </Link>
      </th>
    );
  };
  const vendorHead = (key: VendorSortKey, label: string, right = true) => (
    <th className={`px-3 py-2 font-medium ${right ? "text-right" : "text-left"}`}>
      <Link href={href({ vs: key === "cost" ? undefined : key })} className={`underline-offset-2 hover:underline ${vendorSort === key ? "text-maroon" : ""}`}>
        {label}{vendorSort === key ? " ↓" : ""}
      </Link>
    </th>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">Analytics</h1>
          <p className="text-sm text-muted">Vendor-wise stock{selected ? <> · {selected.name}</> : null} · pieces in the shop right now</p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <a href={csv} className="rounded-md border border-cream bg-white px-3 py-1.5 text-sm font-medium hover:bg-cream">Download CSV</a>
          <PrintButton />
        </div>
      </div>
      {tabs}

      <form className="flex flex-wrap items-end gap-2 rounded-xl border border-cream bg-white p-3 print:hidden">
        <input type="hidden" name="view" value="vstock" />
        <Field label="Vendor">
          <Select name="v" defaultValue={f.vendor} className="max-w-52">
            <option value="">All vendors</option>
            {[...d.vendors].sort((a, b) => a.name.localeCompare(b.name)).map((v) => (
              <option key={v.key} value={v.key}>{v.name}{v.code_no !== null ? ` (no. ${v.code_no})` : ""}</option>
            ))}
          </Select>
        </Field>
        <Field label="Code or name"><Input name="q" defaultValue={f.q} placeholder="e.g. IB850 or haram" className="w-44" /></Field>
        <Field label="Category">
          <Select name="cat" defaultValue={f.category} className="max-w-44">
            <option value="">All categories</option>
            {d.categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Location">
          <Select name="loc" defaultValue={f.location}>
            <option value="">All locations</option>
            {d.locations.map((l) => <option key={l} value={l}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Age">
          <Select name="age" defaultValue={f.age >= 0 ? String(f.age) : ""}>
            <option value="">Any age</option>
            {AGE_BUCKETS.map((a, i) => <option key={a} value={i}>{a}</option>)}
          </Select>
        </Field>
        <Field label="Selling price">
          <Select name="price" defaultValue={f.price >= 0 ? String(f.price) : ""}>
            <option value="">Any price</option>
            {PRICE_BANDS.map((b, i) => <option key={b.label} value={i}>{b.label}</option>)}
          </Select>
        </Field>
        <Field label="Sort by">
          <Select name="s" defaultValue={sort}>
            {Object.entries(SORTS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Order">
          <Select name="d" defaultValue={sp.d === "asc" || sp.d === "desc" ? sp.d : ""}>
            <option value="">Usual (A→Z, biggest first)</option>
            <option value="asc">Low to high / A→Z</option>
            <option value="desc">High to low / Z→A</option>
          </Select>
        </Field>
        {vendorSort !== "cost" && <input type="hidden" name="vs" value={vendorSort} />}
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="zero" value="1" defaultChecked={f.soldOut} /> Include sold out</label>
        <Button>Show</Button>
        <Link href="/shop-admin/analytics?view=vstock" className="pb-2 text-sm underline">Clear</Link>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Designs in stock" value={t.designs} money={false} sub={`${t.pieces} pieces`} />
        <Stat label="At purchase rate" value={t.cost} sub={!f.vendor && filtered ? "for these filters" : f.vendor ? `${pct(t.cost, d.allTotals.cost)} of all vendors` : undefined} />
        <Stat label="At selling price" value={t.value} />
        <Stat label="Profit if all sold" value={t.profit} tone="auto" sub={`${pct(t.profit, t.value)} margin`} />
        <Stat label="Old stock (6+ months)" value={t.oldCost} tone={t.oldCost > 0 ? "bad" : "plain"} sub={`${t.oldPieces} pieces · ${pct(t.oldPieces, t.pieces)}`} />
        <Stat label="Average age" value={t.avgDays === null ? "–" : ageText(t.avgDays)} money={false} sub="per piece, from purchase date" />
      </div>

      <Card title={filtered ? "Stock by vendor (for these filters)" : "Stock by vendor"}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-cream bg-cream/40 text-[11px] uppercase text-stone-500">
              <tr>
                {vendorHead("name", "Vendor", false)}
                {vendorHead("code", "No.")}
                {vendorHead("designs", "Designs")}
                {vendorHead("pieces", "Pieces")}
                {vendorHead("cost", "At purchase rate")}
                <th className="px-3 py-2 text-right font-medium">Share</th>
                {vendorHead("value", "At selling price")}
                {vendorHead("profit", "Profit if sold")}
                {vendorHead("old", "6+ months old")}
                {vendorHead("age", "Avg age")}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {d.vendors.map((v) => (
                <tr key={v.key} className={v.key === f.vendor ? "bg-gold/15" : v.pieces === 0 ? "text-muted" : ""}>
                  <td className="px-3 py-2">
                    <Link href={href({ v: v.key === f.vendor ? undefined : v.key })} className="font-medium underline">{v.name}</Link>
                    <span className="block text-xs text-muted">{[v.city, v.categories ? `${v.categories} categor${v.categories === 1 ? "y" : "ies"}` : ""].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="px-3 py-2 text-right">{v.code_no ?? "–"}</td>
                  <td className="px-3 py-2 text-right">{v.designs}</td>
                  <td className="px-3 py-2 text-right">{v.pieces}</td>
                  <td className="min-w-36 px-3 py-2 text-right">
                    <div className="font-medium">{rupees(v.cost)}</div>
                    <div className="mt-1 h-1.5 rounded-full bg-cream"><div className="ml-auto h-1.5 rounded-full bg-gold" style={{ width: `${v.share * 100}%` }} /></div>
                  </td>
                  <td className="px-3 py-2 text-right">{pct(v.cost, d.allTotals.cost)}</td>
                  <td className="px-3 py-2 text-right">{rupees(v.value)}</td>
                  <td className="px-3 py-2 text-right text-green-700">{rupees(v.profit)}</td>
                  <td className="px-3 py-2 text-right">{v.oldPieces ? <span className="text-red-700">{v.oldPieces}<span className="block text-[10px]">{rupees(v.oldCost)}</span></span> : "–"}</td>
                  <td className={`px-3 py-2 text-right ${v.avgDays !== null ? ageTone(v.avgDays) : ""}`}>{v.avgDays === null ? "–" : ageText(v.avgDays)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-cream font-semibold">
              <tr>
                <td className="px-3 py-2">All vendors</td>
                <td />
                <td className="px-3 py-2 text-right">{d.allTotals.designs}</td>
                <td className="px-3 py-2 text-right">{d.allTotals.pieces}</td>
                <td className="px-3 py-2 text-right">{rupees(d.allTotals.cost)}</td>
                <td className="px-3 py-2 text-right">{d.allTotals.cost ? "100%" : "–"}</td>
                <td className="px-3 py-2 text-right">{rupees(d.allTotals.value)}</td>
                <td className="px-3 py-2 text-right text-green-700">{rupees(d.allTotals.profit)}</td>
                <td className="px-3 py-2 text-right">{d.allTotals.oldPieces || "–"}</td>
                <td className="px-3 py-2 text-right">{d.allTotals.avgDays === null ? "–" : ageText(d.allTotals.avgDays)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">Click a vendor to see only their stock (click again for all). Click a column name to sort vendors by it.</p>
      </Card>

      {selected && (
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <h2 className="font-display text-2xl font-semibold">{selected.name}</h2>
          {selected.id && <Link href={`/shop-admin/analytics?view=vendors&vendor=${selected.id}`} className="rounded-md border border-cream bg-white px-3 py-1.5 text-sm font-medium">Sales analytics →</Link>}
          {selected.id && <Link href={`/shop-admin/products?vendor=${selected.id}`} className="rounded-md border border-cream bg-white px-3 py-1.5 text-sm font-medium">Their products →</Link>}
          <Link href={href({ v: undefined })} className="text-sm underline">← All vendors</Link>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="By category">
          <BarList empty="No stock." rows={d.categoryRows.slice(0, 12).map((c) => ({
            key: c.name, label: <Link href={href({ cat: c.name })} className="underline">{c.name}</Link>, value: c.cost, display: rupees(c.cost), sub: `${c.pieces} pcs · ${c.designs} design${c.designs === 1 ? "" : "s"}`,
          }))} />
        </Card>
        <Card title="By age">
          <BarList rows={d.ageRows.map((a) => ({
            key: a.label, label: <Link href={href({ age: f.age === a.index ? undefined : String(a.index) })} className="underline">{a.label}</Link>,
            value: a.cost, display: rupees(a.cost), sub: `${a.pieces} pcs`, tone: a.index >= 3 ? ("red" as const) : undefined,
          }))} />
        </Card>
        <Card title="By location">
          <BarList empty="No stock." rows={d.locationRows.map((l) => ({
            key: l.name, label: <Link href={href({ loc: f.location === l.name ? undefined : l.name })} className="underline">{l.name}</Link>, value: l.pieces, display: `${l.pieces} pcs`, sub: `${rupees(l.cost)} cost`,
          }))} />
        </Card>
      </div>

      <Card title={`Products (${d.rows.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-cream text-[11px] uppercase text-stone-500">
              <tr>
                <th className="px-2 py-2" />
                {sortHead("code", "Code", false)}
                {sortHead("name", "Name", false)}
                {!f.vendor && sortHead("vendor", "Vendor", false)}
                {sortHead("category", "Category", false)}
                <th className="px-2 py-2 text-left font-medium">Location</th>
                {sortHead("qty", "Pieces")}
                {sortHead("rate", "Purchase rate")}
                {sortHead("price", "Selling price")}
                {sortHead("cost", "Value (purchase)")}
                {sortHead("value", "Value (selling)")}
                {sortHead("profit", "Profit")}
                {sortHead("margin", "Margin")}
                {sortHead("age", "Age")}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {shown.map((r, i) => <ProductRow key={r.id} r={r} n={(page - 1) * PAGE + i + 1} showVendor={!f.vendor} href={href} location={f.location} />)}
            </tbody>
            {d.rows.length > 0 && (
              <tfoot className="border-t-2 border-cream font-semibold">
                <tr>
                  <td className="px-2 py-2" colSpan={f.vendor ? 5 : 6}>Total</td>
                  <td className="px-2 py-2 text-right">{t.pieces}</td>
                  <td colSpan={2} />
                  <td className="px-2 py-2 text-right">{rupees(t.cost)}</td>
                  <td className="px-2 py-2 text-right">{rupees(t.value)}</td>
                  <td className="px-2 py-2 text-right text-green-700">{rupees(t.profit)}</td>
                  <td className="px-2 py-2 text-right">{pct(t.profit, t.value)}</td>
                  <td className="px-2 py-2 text-right">{t.avgDays === null ? "–" : ageText(t.avgDays)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {!d.rows.length && <p className="p-4 text-sm text-muted">No products match. Try fewer filters, or tick &quot;Include sold out&quot;.</p>}
        {pages > 1 && (
          <nav className="mt-3 flex items-center gap-3 text-sm print:hidden">
            {page > 1 && <Link href={href({ p: String(page - 1) })} className="underline">← Previous</Link>}
            <span>Page {page} of {pages} · {PAGE} per page</span>
            {page < pages && <Link href={href({ p: String(page + 1) })} className="underline">Next →</Link>}
          </nav>
        )}
        <p className="mt-2 text-xs text-muted">
          Click a column name to sort; click it again to turn the order round. Age counts from the purchase date (or the day the product was added).
          The CSV download has every product in this list, with the same filters and order.
        </p>
      </Card>
    </div>
  );
}

function ProductRow({ r, n, showVendor, href, location }: { r: VSRow; n: number; showVendor: boolean; href: (o: Record<string, string | undefined>) => string; location: string }) {
  const where = location ? [{ name: location, qty: r.qty }] : r.locations;
  return (
    <tr className={r.qty === 0 ? "text-muted" : ""}>
      <td className="px-2 py-2 text-xs text-muted">{n}.</td>
      <td className="whitespace-nowrap px-2 py-2"><Link href={`/shop-admin?code=${encodeURIComponent(r.sku)}`} className="font-mono underline">{r.sku}</Link></td>
      <td className="min-w-40 px-2 py-2">{r.name}{r.rack && <span className="block text-[10px] text-muted">Rack {r.rack}</span>}</td>
      {showVendor && <td className="min-w-32 px-2 py-2 text-xs"><Link href={href({ v: r.vendor_id ?? "none" })} className="underline">{r.vendor}</Link></td>}
      <td className="px-2 py-2 text-xs">{r.category}</td>
      <td className="whitespace-nowrap px-2 py-2 text-xs">{where.length ? where.map((l) => `${l.name}${where.length > 1 ? ` ${l.qty}` : ""}`).join(", ") : "–"}</td>
      <td className="px-2 py-2 text-right font-medium">{r.qty > 0 ? r.qty : <Badge tone="warn">0</Badge>}</td>
      <td className="px-2 py-2 text-right">{rupees(r.purchase_rate)}</td>
      <td className="px-2 py-2 text-right">{rupees(r.price)}</td>
      <td className="px-2 py-2 text-right">{rupees(r.cost)}</td>
      <td className="px-2 py-2 text-right">{rupees(r.value)}</td>
      <td className={`px-2 py-2 text-right ${r.profit < 0 ? "text-red-700" : "text-green-700"}`}>{rupees(r.profit)}</td>
      <td className="px-2 py-2 text-right">{Math.round(r.margin * 100)}%</td>
      <td className={`whitespace-nowrap px-2 py-2 text-right ${ageTone(r.days)}`} title={`Since ${r.since}`}>{ageText(r.days)}</td>
    </tr>
  );
}
