"use client";

import { rupees } from "@abh/core";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteCounterDay, saveCounterDay, saveMonthPlan } from "@/app/shop-admin/analytics/tracker-actions";
import { Button, Field, Input } from "@/components/admin/ui";

type Day = { staff: string; bills: number; gross: number; returns: number; discount: number; remarks: string };
type FromBills = { bills: number; gross: number; discount: number; returns: number };

const show = (n: number | undefined) => (n ? String(n) : "");
const num = (v: string) => Number(v.replace(/,/g, "")) || 0;
const trackerHref = (day: string) => `/shop-admin/analytics?view=tracker&month=${day.slice(0, 7)}&day=${day}`;

/** Enter (or correct) one day of the counter register: the yellow cells of the Daily Sales sheet. */
export function CounterForm({ day, today, saved, staffNames, fromBills }: { day: string; today: string; saved: Day | null; staffNames: string[]; fromBills: FromBills | null }) {
  const router = useRouter();
  const [f, setF] = useState({
    staff: saved?.staff ?? staffNames[0] ?? "",
    bills: show(saved?.bills),
    gross: show(saved?.gross),
    returns: show(saved?.returns),
    discount: show(saved?.discount),
    remarks: saved?.remarks ?? "",
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const net = num(f.gross) - num(f.returns) - num(f.discount);
  const bills = num(f.bills);

  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await saveCounterDay({ day, ...f });
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg({ ok: true, text: `Saved. Net sale ${rupees(net)}.` });
      router.refresh();
    });
  const remove = () => {
    if (!window.confirm("Remove this day's figures?")) return;
    start(async () => {
      const r = await deleteCounterDay(day);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setF({ staff: f.staff, bills: "", gross: "", returns: "", discount: "", remarks: "" });
      setMsg({ ok: true, text: "Removed." });
      router.refresh();
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-3"
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Date">
          <Input type="date" value={day} max={today} required onChange={(e) => e.target.value && router.push(trackerHref(e.target.value))} />
        </Field>
        <Field label="Cashier / staff">
          <Input value={f.staff} onChange={set("staff")} list="counter-staff" maxLength={60} placeholder="Name" />
          <datalist id="counter-staff">{staffNames.map((n) => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="No. of bills">
          <Input type="number" min="0" step="1" inputMode="numeric" value={f.bills} onChange={set("bills")} placeholder="0" />
        </Field>
        <Field label="Gross sale (₹)">
          <Input type="number" min="0" step="0.01" inputMode="decimal" value={f.gross} onChange={set("gross")} placeholder="0" />
        </Field>
        <Field label="Returns (₹)">
          <Input type="number" min="0" step="0.01" inputMode="decimal" value={f.returns} onChange={set("returns")} placeholder="0" />
        </Field>
        <Field label="Discount (₹)">
          <Input type="number" min="0" step="0.01" inputMode="decimal" value={f.discount} onChange={set("discount")} placeholder="0" />
        </Field>
      </div>
      <Field label="Remarks (money pending, small shop spends…)">
        <Input value={f.remarks} onChange={set("remarks")} maxLength={500} placeholder="e.g. 620 pending from Jyothi" />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-cream/50 px-3 py-2 text-sm">
        <span>
          Net sale <b className={net < 0 ? "text-red-700" : ""}>{rupees(net)}</b>
          <span className="text-muted"> · avg bill {bills ? rupees(Math.round(net / bills)) : "–"}</span>
        </span>
        <span className="flex gap-2">
          {saved && <Button type="button" variant="danger" disabled={pending} onClick={remove}>Remove</Button>}
          <Button disabled={pending}>{pending ? "Saving…" : saved ? "Update day" : "Save day"}</Button>
        </span>
      </div>
      {fromBills && fromBills.bills > 0 && (
        <p className="text-xs text-muted">
          Bills made on the site this day: {fromBills.bills} bill{fromBills.bills === 1 ? "" : "s"}, gross {rupees(fromBills.gross)}
          {fromBills.discount ? `, discount ${rupees(fromBills.discount)}` : ""}
          {fromBills.returns ? `, returns ${rupees(fromBills.returns)}` : ""}.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => setF({ ...f, bills: String(fromBills.bills), gross: String(fromBills.gross), discount: show(fromBills.discount), returns: show(fromBills.returns) })}
          >
            Use these figures
          </button>
        </p>
      )}
      {msg && <p className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </form>
  );
}

/** Target, gross margin % and desired profit for a month: the gold cells of Profit & Targets. */
export function PlanForm({ month, target, margin, profit }: { month: string; target: number; margin: number; profit: number }) {
  const router = useRouter();
  const [f, setF] = useState({ sales_target: show(target), margin_pct: show(margin), desired_profit: show(profit) });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setMsg(null);
          const r = await saveMonthPlan({ month, ...f });
          if (!r.ok) return setMsg({ ok: false, text: r.error });
          setMsg({ ok: true, text: "Saved." });
          router.refresh();
        });
      }}
      className="space-y-2"
    >
      <div className="grid grid-cols-3 gap-2">
        <Field label="Sales target (₹)"><Input type="number" min="0" step="1" value={f.sales_target} onChange={set("sales_target")} placeholder="0" /></Field>
        <Field label="Gross margin %"><Input type="number" min="0" max="100" step="0.1" value={f.margin_pct} onChange={set("margin_pct")} placeholder="50" /></Field>
        <Field label="Desired profit (₹)"><Input type="number" min="0" step="1" value={f.desired_profit} onChange={set("desired_profit")} placeholder="0" /></Field>
      </div>
      <div className="flex items-center gap-3">
        <Button variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save month plan"}</Button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}
