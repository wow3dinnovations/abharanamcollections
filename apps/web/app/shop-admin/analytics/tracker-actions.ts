"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";

type Result = { ok: true } | { ok: false; error: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** A money or count box: empty is 0; anything else must be a number, 0 or more. */
function amount(v: string, label: string, whole = false): number {
  const t = v.trim().replace(/,/g, "");
  if (t === "") return 0;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label}: enter a number (0 or more).`);
  if (whole && !Number.isInteger(n)) throw new Error(`${label}: enter a whole number.`);
  return whole ? n : Math.round(n * 100) / 100;
}

function message(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (/shop_daily_counter|shop_month_plan|does not exist|schema cache/i.test(msg)) {
    return "The daily tracker is not set up in the database yet. Run the database update (shop-update-2026-12-01.sql) first.";
  }
  return msg || "Something went wrong. Please try again.";
}

export type CounterInput = { day: string; staff: string; bills: string; gross: string; returns: string; discount: string; remarks: string };

/** Saves one day of the counter register (a day already entered is replaced). */
export async function saveCounterDay(input: CounterInput): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!DAY.test(input.day) || Number.isNaN(Date.parse(input.day))) return { ok: false, error: "Choose the date." };
    const row = {
      day: input.day,
      staff: input.staff.trim().slice(0, 60),
      bills: amount(input.bills, "No. of bills", true),
      gross: amount(input.gross, "Gross sale"),
      returns: amount(input.returns, "Returns"),
      discount: amount(input.discount, "Discount"),
      remarks: input.remarks.trim().slice(0, 500),
      updated_at: new Date().toISOString(),
    };
    if (row.returns + row.discount > row.gross) return { ok: false, error: "Returns + discount are more than the gross sale. Please check the figures." };
    const { error } = await supabase.from("shop_daily_counter").upsert(row, { onConflict: "day" });
    if (error) throw new Error(error.message);
    revalidatePath("/shop-admin/analytics");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function deleteCounterDay(day: string): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!DAY.test(day)) return { ok: false, error: "Choose the date." };
    const { error } = await supabase.from("shop_daily_counter").delete().eq("day", day);
    if (error) throw new Error(error.message);
    revalidatePath("/shop-admin/analytics");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export type PlanInput = { month: string; sales_target: string; margin_pct: string; desired_profit: string };

/** The month's sales target, gross margin % and desired profit. */
export async function saveMonthPlan(input: PlanInput): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!MONTH.test(input.month)) return { ok: false, error: "Choose the month." };
    const margin = amount(input.margin_pct, "Gross margin %");
    if (margin > 100) return { ok: false, error: "Gross margin % must be 100 or less." };
    const { error } = await supabase.from("shop_month_plan").upsert(
      {
        month: `${input.month}-01`,
        sales_target: amount(input.sales_target, "Sales target"),
        margin_pct: margin,
        desired_profit: amount(input.desired_profit, "Desired profit"),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "month" },
    );
    if (error) throw new Error(error.message);
    revalidatePath("/shop-admin/analytics");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
