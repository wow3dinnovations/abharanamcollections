import "server-only";
import { requireAdmin } from "@/lib/admin";
import { addMonths, monthRange } from "@/lib/shop/reports";
import { fyStart, type CounterDay, type MonthPlan } from "@/lib/shop/tracker-calc";

export type TrackerData = {
  months: string[]; // the 12 months of the business year, YYYY-MM
  days: CounterDay[]; // every entered day of the year
  plans: Map<string, MonthPlan>;
  expenses: Map<string, { total: number; byType: Map<string, number> }>;
  staffNames: string[];
  missingTables: boolean;
};

/** Everything the Daily tracker shows for the business year (Sep–Aug) that holds `month`. */
export async function getTracker(month: string): Promise<TrackerData> {
  const { supabase } = await requireAdmin();
  const start = fyStart(month);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(start, i));
  const from = `${start}-01`;
  const to = monthRange(months[11]!).to;

  const [days, plans, exp, staff] = await Promise.all([
    supabase.from("shop_daily_counter").select("day, staff, bills, gross, returns, discount, remarks").gte("day", from).lte("day", to).order("day"),
    supabase.from("shop_month_plan").select("month, sales_target, margin_pct, desired_profit").gte("month", from).lte("month", to),
    supabase.from("shop_expenses").select("spent_on, category, amount").gte("spent_on", from).lte("spent_on", to).limit(10000),
    supabase.from("shop_daily_counter").select("staff").neq("staff", "").order("day", { ascending: false }).limit(1000),
  ]);
  if (days.error) console.error("shop_daily_counter:", days.error.message);

  const expenses = new Map<string, { total: number; byType: Map<string, number> }>();
  for (const e of exp.data ?? []) {
    const m = e.spent_on.slice(0, 7);
    const r = expenses.get(m) ?? { total: 0, byType: new Map<string, number>() };
    r.total += Number(e.amount);
    r.byType.set(e.category, (r.byType.get(e.category) ?? 0) + Number(e.amount));
    expenses.set(m, r);
  }

  const names = new Map<string, string>();
  for (const s of staff.data ?? []) if (!names.has(s.staff.toLowerCase())) names.set(s.staff.toLowerCase(), s.staff);

  return {
    months,
    days: (days.data ?? []).map((d) => ({
      day: d.day, staff: d.staff, bills: Number(d.bills), gross: Number(d.gross), returns: Number(d.returns), discount: Number(d.discount), remarks: d.remarks,
    })),
    plans: new Map(
      (plans.data ?? []).map((p) => [
        p.month.slice(0, 7),
        { month: p.month.slice(0, 7), sales_target: Number(p.sales_target), margin_pct: Number(p.margin_pct), desired_profit: Number(p.desired_profit) },
      ]),
    ),
    expenses,
    staffNames: [...names.values()].slice(0, 30),
    // Before the database update is run, the page says so instead of showing an empty tracker.
    missingTables: !!days.error && /shop_daily_counter|does not exist|schema cache/i.test(days.error.message),
  };
}
