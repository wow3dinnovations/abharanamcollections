# Daily counter tracker (Analytics → Daily tracker)

The Excel "Daily Counter Tracker" now lives on the site. Everything the sheet worked out (net sale, month
summary, target achievement, break-even, profit target, daily sales needed, cashier performance, year totals)
is worked out on the page.

## One time: database update

Supabase → **SQL Editor → New query** → paste all of `shop-update-2026-12-01.sql` → **Run**.
It creates the tracker and copies in every day from the Excel sheet (6 Sep to 1 Dec 2026), the September and
October targets / margin / desired profit, and the September and October expenses (only if that month has no
expenses on the site yet). Running it again does no harm.

## Every day

1. Shop software → **Analytics → Daily tracker**. Today's date is already chosen.
2. Fill the same boxes as the yellow cells in the sheet: **Cashier / staff, No. of bills, Gross sale, Returns,
   Discount, Remarks**. Net sale and average bill show as you type.
3. Press **Save day**. Saving the same date again replaces it (use it to correct a figure).

To enter or fix another day, change the **Date** box, or press **Enter / Edit** next to a day in the
**Day by day** table. Days not entered yet in the month are listed under the form. For a closed day, enter 0 bills.
If the bills for that day were made on the site, the form shows their totals with **Use these figures**.

## Once a month

* **Month plan** (right of the form): sales target, gross margin % (profit after product cost, e.g. 50) and
  the profit you want after expenses. Same as the gold cells of *Profit & Targets*.
* **Expenses**: add rent, electricity, marketing, shop supplies… on **Shop expenses**. The tracker adds up the
  month's expenses from there (this replaces typing them into *Profit & Targets*).

## Where the sheet's parts are

| Excel sheet | On the site |
|---|---|
| Setup (staff list) | Names you type are remembered and offered in the Cashier / staff box |
| Daily Sales | The entry form + **Day by day** table |
| Monthly Summary, Dashboard | Month tiles, **Monthly performance** table, year-so-far tiles, cashier performance |
| Profit & Targets, Executive Dashboard | **Profit, expenses and target** tiles + month plan form |

Business year: September to August, like the sheet. Use ← → or the month box to change month.
