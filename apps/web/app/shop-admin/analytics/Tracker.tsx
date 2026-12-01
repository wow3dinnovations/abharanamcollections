import { rupees } from "@abh/core";
import Link from "next/link";
import { Badge, Button, Card, Input } from "@/components/admin/ui";
import { Columns } from "@/components/shop/Charts";
import { CounterForm, PlanForm } from "@/components/shop/CounterForm";
import { money, Section, Stat } from "@/components/shop/Stats";
import { addDays, addMonths, dayName, EXPENSE_TYPES, getReport, monthName, monthRange, pickDay, pickMonth } from "@/lib/shop/reports";
import { istToday } from "@/lib/shop/server";
import { getTracker } from "@/lib/shop/tracker";
import { byStaff, fyLabel, monthTotals, netOf, profitPlan } from "@/lib/shop/tracker-calc";

const pct = (n: number | null) => (n === null ? "–" : `${(n * 100).toFixed(1)}%`);
const href = (month: string, day?: string) => `/shop-admin/analytics?view=tracker&month=${month}${day ? `&day=${day}` : ""}`;

/** Analytics → Daily tracker: the Excel "Daily Counter Tracker" on the site. */
export async function Tracker({ month: m, day: d }: { month?: string; day?: string }) {
  const today = istToday();
  // The day being entered: the one asked for, else today (or the 1st, for another month).
  let day = pickDay(d, "");
  const month = day ? day.slice(0, 7) : pickMonth(m, today.slice(0, 7));
  if (!day) day = month === today.slice(0, 7) ? today : `${month}-01`;
  if (day > today) day = today;

  const [t, bills] = await Promise.all([getTracker(month), getReport(day, day, "total")]);
  if (t.missingTables) {
    return (
      <Card title="One step before the first use">
        <p className="text-sm">
          The daily tracker needs a database update. In Supabase, open <b>SQL Editor → New query</b>, paste all of
          <b> shop-update-2026-12-01.sql</b> and press <b>Run</b>. Then open this page again. Your September to December
          figures from the Excel sheet are copied in by the same update.
        </p>
      </Card>
    );
  }

  const saved = t.days.find((x) => x.day === day) ?? null;
  const plan = t.plans.get(month);
  const cur = monthTotals(month, t.days, plan);
  const exp = t.expenses.get(month);
  const pp = profitPlan(month, cur.net, exp?.total ?? 0, plan, today);
  const fy = t.months.map((mo) => {
    const tot = monthTotals(mo, t.days, t.plans.get(mo));
    const p = profitPlan(mo, tot.net, t.expenses.get(mo)?.total ?? 0, t.plans.get(mo), today);
    return { ...tot, expenses: p.expenses, op: p.operatingProfit, margin: p.marginPct, hasData: tot.bills > 0 || tot.gross > 0 || p.expenses > 0 };
  });
  const fyTot = {
    days: fy.reduce((s, r) => s + r.days, 0), bills: fy.reduce((s, r) => s + r.bills, 0), gross: fy.reduce((s, r) => s + r.gross, 0),
    leak: fy.reduce((s, r) => s + r.returns + r.discount, 0), net: fy.reduce((s, r) => s + r.net, 0), target: fy.reduce((s, r) => s + r.target, 0),
    expenses: fy.reduce((s, r) => s + r.expenses, 0),
  };
  const best = [...t.days].sort((a, b) => netOf(b) - netOf(a))[0];

  const { to } = monthRange(month);
  const lastDay = month === today.slice(0, 7) ? today : to;
  const monthDays: string[] = [];
  if (month <= today.slice(0, 7)) for (let x = `${month}-01`; x <= lastDay; x = addDays(x, 1)) monthDays.push(x);
  const byDay = new Map(t.days.map((x) => [x.day, x]));
  const monthRows = t.days.filter((x) => x.day.startsWith(month));
  const staff = byStaff(monthRows);
  const missing = monthDays.filter((x) => !byDay.has(x) && x < today);
  const b = bills[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2 text-sm">
          <Link href={href(addMonths(month, -1))} className="rounded-md border border-cream bg-white px-2 py-1">←</Link>
          <form className="flex gap-2">
            <input type="hidden" name="view" value="tracker" />
            <Input type="month" name="month" defaultValue={month} aria-label="Month" />
            <Button variant="secondary">Show</Button>
          </form>
          <Link href={href(addMonths(month, 1))} className="rounded-md border border-cream bg-white px-2 py-1">→</Link>
        </div>
        <p className="text-sm text-muted">{fyLabel(month)} · business year September to August</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Card title={saved ? `Edit ${dayName(day, true)}` : `Enter ${dayName(day, true)}`}>
          <CounterForm key={day} day={day} today={today} saved={saved} staffNames={t.staffNames} fromBills={b ? { bills: b.bills, gross: b.gross, discount: b.discount, returns: b.returns } : null} />
          {missing.length > 0 && (
            <p className="mt-3 text-xs text-amber-800">
              Not entered yet in {monthName(month)}:{" "}
              {missing.slice(-8).map((x, i) => (
                <span key={x}>{i ? ", " : ""}<Link className="underline" href={href(month, x)}>{Number(x.slice(8))}</Link></span>
              ))}
              {missing.length > 8 ? ` and ${missing.length - 8} more` : ""}. Enter 0 bills for a day the shop was closed.
            </p>
          )}
        </Card>

        <Card title={`${monthName(month)} plan`}>
          <PlanForm key={month} month={month} target={plan?.sales_target ?? 0} margin={plan?.margin_pct ?? 0} profit={plan?.desired_profit ?? 0} />
          <p className="mt-3 text-xs text-muted">
            Sales target = what you want to sell this month. Gross margin % = profit on sales after the product&apos;s cost (not the markup).
            Desired profit = what you want to keep after expenses. Expenses come from{" "}
            <Link className="underline" href={`/shop-admin/expenses?month=${month}`}>Expenses</Link>.
          </p>
        </Card>
      </div>

      <Section title={monthName(month)}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Net sales" value={cur.net} sub={`Gross ${rupees(cur.gross)} less returns & discounts`} />
          <Stat label="Bills" value={cur.bills} money={false} sub={`across ${cur.days} recorded day${cur.days === 1 ? "" : "s"}`} />
          <Stat label="Average bill value" value={Math.round(cur.avgBill)} sub={`avg per day ${rupees(cur.days ? Math.round(cur.net / cur.days) : 0)}`} />
          <Stat
            label="Target achievement"
            value={pct(cur.achieved)}
            money={false}
            tone={cur.achieved === null ? "plain" : cur.achieved >= 1 ? "good" : "plain"}
            sub={cur.target ? `Target ${rupees(cur.target)} · gap ${cur.variance < 0 ? "−" : "+"}${rupees(Math.abs(cur.variance))}` : "No sales target set"}
          />
        </div>
      </Section>

      <Section title="Profit, expenses and target" note="From this month's expenses, gross margin % and desired profit.">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Total expenses" value={pp.expenses} tone={pp.expenses > 0 ? "bad" : "plain"} />
          <Stat label="Break-even sales" value={pp.breakEven === null ? "Enter margin" : Math.round(pp.breakEven)} money={pp.breakEven !== null} sub="expenses ÷ gross margin" />
          <Stat label="Profit target sales" value={pp.profitTarget === null ? "Enter margin" : Math.round(pp.profitTarget)} money={pp.profitTarget !== null} sub="(expenses + desired profit) ÷ margin" />
          <Stat label="Sales remaining" value={pp.remaining === null ? "–" : Math.round(pp.remaining)} money={pp.remaining !== null} tone={pp.remaining === 0 ? "good" : "plain"} sub={`${pp.daysLeft} day${pp.daysLeft === 1 ? "" : "s"} left in the month`} />
          <Stat label="Est. operating profit" value={Math.round(pp.operatingProfit)} tone="auto" sub={`gross profit ${rupees(Math.round(pp.grossProfit))} − expenses`} />
          <Stat label="Daily sales needed" value={pp.dailyNeeded === null ? "Enter margin" : Math.round(pp.dailyNeeded)} money={pp.dailyNeeded !== null} sub={pp.daysLeft ? "the team's daily run-rate goal" : "the month is over"} />
          <Stat label="Gross margin" value={pp.marginPct ? `${pp.marginPct}%` : "–"} money={false} sub={`desired profit ${rupees(pp.desiredProfit)}`} />
          <div className="flex items-center justify-center rounded-xl border border-cream bg-white p-4">
            {pp.marginPct ? (pp.achieved ? <Badge tone="good">TARGET ACHIEVED</Badge> : <Badge tone="warn">WORKING TOWARDS TARGET</Badge>) : <span className="text-sm text-muted">Set a margin to see status</span>}
          </div>
        </div>
        {exp && exp.total > 0 && (
          <p className="text-xs text-muted">
            Expenses: {[...exp.byType.entries()].sort((a, c) => c[1] - a[1]).map(([k, v]) => `${EXPENSE_TYPES[k] ?? k} ${rupees(v)}`).join(" · ")}
          </p>
        )}
      </Section>

      <Card title="Day by day">
        {monthDays.length > 0 && (
          <Columns
            height={120}
            labelEvery={Math.max(1, Math.ceil(monthDays.length / 10))}
            points={monthDays.map((x) => {
              const r = byDay.get(x);
              const n = r ? netOf(r) : 0;
              return { key: x, label: x.slice(8), value: Math.max(0, n), title: `${dayName(x, true)}: ${rupees(n)}${r ? ` · ${r.bills} bills` : " · not entered"}`, muted: !r };
            })}
          />
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-cream text-[11px] uppercase text-stone-500">
              <tr>
                {["Date", "Cashier / staff", "Bills", "Gross", "Returns", "Discount", "Net sale", "Avg bill", "Remarks", ""].map((h, i) => (
                  <th key={h || i} className={`px-2 py-2 font-medium ${i >= 2 && i <= 7 ? "text-right" : "text-left"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {[...monthDays].reverse().map((x) => {
                const r = byDay.get(x);
                return (
                  <tr key={x} className={x === day ? "bg-gold/10" : r ? "" : "text-muted"}>
                    <td className="whitespace-nowrap px-2 py-1.5">{dayName(x, true)}</td>
                    <td className="px-2 py-1.5">{r?.staff || (r ? "–" : "")}</td>
                    <td className="px-2 py-1.5 text-right">{r ? r.bills : ""}</td>
                    <td className="px-2 py-1.5 text-right">{r ? money(r.gross) : ""}</td>
                    <td className="px-2 py-1.5 text-right">{r?.returns ? money(r.returns) : r ? "–" : ""}</td>
                    <td className="px-2 py-1.5 text-right">{r?.discount ? money(r.discount) : r ? "–" : ""}</td>
                    <td className="px-2 py-1.5 text-right font-medium">{r ? money(netOf(r)) : ""}</td>
                    <td className="px-2 py-1.5 text-right">{r?.bills ? money(Math.round(netOf(r) / r.bills)) : ""}</td>
                    <td className="max-w-64 px-2 py-1.5 text-xs">{r?.remarks}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 print:hidden">
                      <Link className="text-xs underline" href={href(month, x)}>{r ? "Edit" : "Enter"}</Link>
                    </td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-cream font-semibold">
                <td className="px-2 py-1.5">Month total</td>
                <td />
                <td className="px-2 py-1.5 text-right">{cur.bills}</td>
                <td className="px-2 py-1.5 text-right">{money(cur.gross)}</td>
                <td className="px-2 py-1.5 text-right">{money(cur.returns)}</td>
                <td className="px-2 py-1.5 text-right">{money(cur.discount)}</td>
                <td className="px-2 py-1.5 text-right">{money(cur.net)}</td>
                <td className="px-2 py-1.5 text-right">{money(Math.round(cur.avgBill))}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
          {!monthDays.length && <p className="p-2 text-sm text-muted">{monthName(month)} has not started yet.</p>}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title="Cashier performance">
          {staff.length ? (
            <table className="w-full text-sm">
              <thead className="border-b border-cream text-[11px] uppercase text-stone-500">
                <tr><th className="px-2 py-2 text-left font-medium">Staff</th><th className="px-2 py-2 text-right font-medium">Days</th><th className="px-2 py-2 text-right font-medium">Bills</th><th className="px-2 py-2 text-right font-medium">Net sale</th><th className="px-2 py-2 text-right font-medium">Share</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {staff.map((s) => (
                  <tr key={s.name}>
                    <td className="px-2 py-1.5">{s.name}</td>
                    <td className="px-2 py-1.5 text-right">{s.days}</td>
                    <td className="px-2 py-1.5 text-right">{s.bills}</td>
                    <td className="px-2 py-1.5 text-right">{money(s.net)}</td>
                    <td className="px-2 py-1.5 text-right">{cur.net > 0 ? pct(s.net / cur.net) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted">No days entered in {monthName(month)}.</p>
          )}
        </Card>

        <Card title={`${fyLabel(month)} so far`}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Net sales" value={fyTot.net} sub={fyTot.target ? `${pct(fyTot.net / fyTot.target)} of ${rupees(fyTot.target)} target` : undefined} />
            <Stat label="Bills" value={fyTot.bills} money={false} sub={`avg bill ${rupees(fyTot.bills ? Math.round(fyTot.net / fyTot.bills) : 0)}`} />
            <Stat label="Best single day" value={best ? netOf(best) : 0} sub={best ? `on ${dayName(best.day)}` : "no data yet"} />
            <Stat label="Returns + discounts" value={fyTot.leak} sub={`leakage ${fyTot.gross ? pct(fyTot.leak / fyTot.gross) : "–"} of gross sale`} />
          </div>
        </Card>
      </div>

      <Card title="Monthly performance">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-cream text-[11px] uppercase text-stone-500">
              <tr>
                {["Month", "Days", "Bills", "Gross sale", "Returns + disc.", "Net sale", "Avg bill", "Target", "Achieved", "Variance", "Expenses", "Est. op. profit", ""].map((h, i) => (
                  <th key={h || i} className={`px-2 py-2 font-medium ${i && i < 12 ? "text-right" : "text-left"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {fy.map((r) => (
                <tr key={r.month} className={r.month === month ? "bg-gold/10" : r.hasData ? "" : "text-muted"}>
                  <td className="whitespace-nowrap px-2 py-1.5"><Link className="underline" href={href(r.month)}>{monthName(r.month)}</Link></td>
                  <td className="px-2 py-1.5 text-right">{r.days}</td>
                  <td className="px-2 py-1.5 text-right">{r.bills}</td>
                  <td className="px-2 py-1.5 text-right">{money(r.gross)}</td>
                  <td className="px-2 py-1.5 text-right">{money(r.returns + r.discount)}</td>
                  <td className="px-2 py-1.5 text-right font-medium">{money(r.net)}</td>
                  <td className="px-2 py-1.5 text-right">{money(Math.round(r.avgBill))}</td>
                  <td className="px-2 py-1.5 text-right">{r.target ? money(r.target) : "–"}</td>
                  <td className="px-2 py-1.5 text-right">{pct(r.achieved)}</td>
                  <td className={`px-2 py-1.5 text-right ${r.target ? (r.variance < 0 ? "text-red-700" : "text-green-700") : ""}`}>{r.target ? money(r.variance) : "–"}</td>
                  <td className="px-2 py-1.5 text-right text-red-700">{r.expenses ? money(r.expenses) : "–"}</td>
                  <td className={`px-2 py-1.5 text-right ${r.margin ? (r.op < 0 ? "text-red-700" : "text-green-700") : ""}`}>{r.margin ? money(Math.round(r.op)) : "–"}</td>
                  <td className="whitespace-nowrap px-2 py-1.5">{r.target ? (r.variance >= 0 ? <Badge tone="good">Achieved</Badge> : r.hasData ? <Badge>In progress</Badge> : null) : null}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-cream font-semibold">
                <td className="px-2 py-1.5">Year total</td>
                <td className="px-2 py-1.5 text-right">{fyTot.days}</td>
                <td className="px-2 py-1.5 text-right">{fyTot.bills}</td>
                <td className="px-2 py-1.5 text-right">{money(fyTot.gross)}</td>
                <td className="px-2 py-1.5 text-right">{money(fyTot.leak)}</td>
                <td className="px-2 py-1.5 text-right">{money(fyTot.net)}</td>
                <td className="px-2 py-1.5 text-right">{money(fyTot.bills ? Math.round(fyTot.net / fyTot.bills) : 0)}</td>
                <td className="px-2 py-1.5 text-right">{fyTot.target ? money(fyTot.target) : "–"}</td>
                <td className="px-2 py-1.5 text-right">{fyTot.target ? pct(fyTot.net / fyTot.target) : "–"}</td>
                <td className="px-2 py-1.5 text-right">{fyTot.target ? money(fyTot.net - fyTot.target) : "–"}</td>
                <td className="px-2 py-1.5 text-right">{money(fyTot.expenses)}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">
          These figures are the counter register typed in above. They are separate from bills made on the site (Overview and Sales tabs).
        </p>
      </Card>
    </div>
  );
}
