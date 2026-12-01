// Daily counter tracker: the sums the Excel "Daily Counter Tracker" did, as plain functions.
// Net sale = gross − returns − discount. A day "counts" as recorded when it has at least one bill.

export type CounterDay = {
  day: string; // YYYY-MM-DD
  staff: string;
  bills: number;
  gross: number;
  returns: number;
  discount: number;
  remarks: string;
};

export type MonthPlan = { month: string; sales_target: number; margin_pct: number; desired_profit: number };

export type MonthTotals = {
  month: string; // YYYY-MM
  days: number; // days with bills
  bills: number;
  gross: number;
  returns: number;
  discount: number;
  net: number;
  avgBill: number;
  target: number;
  achieved: number | null; // net ÷ target (null without a target)
  variance: number; // net − target
};

export type ProfitPlan = {
  expenses: number;
  marginPct: number;
  desiredProfit: number;
  breakEven: number | null; // expenses ÷ margin
  profitTarget: number | null; // (expenses + desired profit) ÷ margin
  grossProfit: number; // net × margin
  operatingProfit: number; // gross profit − expenses
  remaining: number | null; // what is still to sell for the profit target
  daysLeft: number;
  dailyNeeded: number | null;
  achieved: boolean;
};

export const netOf = (d: Pick<CounterDay, "gross" | "returns" | "discount">) => d.gross - d.returns - d.discount;

export function monthTotals(month: string, days: CounterDay[], plan?: MonthPlan): MonthTotals {
  const rows = days.filter((d) => d.day.startsWith(month));
  const sum = (k: "bills" | "gross" | "returns" | "discount") => rows.reduce((s, d) => s + d[k], 0);
  const bills = sum("bills");
  const gross = sum("gross");
  const returns = sum("returns");
  const discount = sum("discount");
  const net = gross - returns - discount;
  const target = plan?.sales_target ?? 0;
  return {
    month,
    days: rows.filter((d) => d.bills > 0).length,
    bills,
    gross,
    returns,
    discount,
    net,
    avgBill: bills ? net / bills : 0,
    target,
    achieved: target > 0 ? net / target : null,
    variance: net - target,
  };
}

/** Days left to sell in a month, counting today: 0 for a past month, the whole month for a future one. */
export function daysLeft(month: string, today: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const thisMonth = today.slice(0, 7);
  if (month < thisMonth) return 0;
  if (month > thisMonth) return last;
  return last - Number(today.slice(8, 10)) + 1;
}

/** The Profit & Targets sheet for one month. */
export function profitPlan(month: string, net: number, expenses: number, plan: MonthPlan | undefined, today: string): ProfitPlan {
  const marginPct = plan?.margin_pct ?? 0;
  const desiredProfit = plan?.desired_profit ?? 0;
  const m = marginPct / 100;
  const breakEven = m > 0 ? expenses / m : null;
  const profitTarget = m > 0 ? (expenses + desiredProfit) / m : null;
  const grossProfit = net * m;
  const operatingProfit = grossProfit - expenses;
  const remaining = profitTarget === null ? null : Math.max(0, profitTarget - net);
  const left = daysLeft(month, today);
  return {
    expenses,
    marginPct,
    desiredProfit,
    breakEven,
    profitTarget,
    grossProfit,
    operatingProfit,
    remaining,
    daysLeft: left,
    dailyNeeded: remaining === null ? null : remaining <= 0 ? 0 : remaining / Math.max(1, left),
    achieved: m > 0 && operatingProfit >= desiredProfit,
  };
}

/** Business year runs September to August (as in the sheet). "2026-11" -> "2026-09". */
export function fyStart(month: string) {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return `${m >= 9 ? y : y - 1}-09`;
}

/** "FY 2026-27" for a month. */
export function fyLabel(month: string) {
  const y = Number(fyStart(month).slice(0, 4));
  return `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

/** Bills and net sale per person on the counter. */
export function byStaff(days: CounterDay[]) {
  const map = new Map<string, { name: string; days: number; bills: number; net: number }>();
  for (const d of days) {
    const name = d.staff.trim() || "Not given";
    const r = map.get(name.toLowerCase()) ?? { name, days: 0, bills: 0, net: 0 };
    if (d.bills > 0) r.days += 1;
    r.bills += d.bills;
    r.net += netOf(d);
    map.set(name.toLowerCase(), r);
  }
  return [...map.values()].sort((a, b) => b.net - a.net);
}
