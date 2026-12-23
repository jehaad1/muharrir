# Due date popover: the four tiles

The rule for the quick picks in the date popover. It is `quickDays` in `packages/core/src/features/due/quick.ts`, and
`packages/core/tests/due-quick.test.ts` (EC-DUE-20) checks it against the table below. An app with its own date picker
can follow the same table.

## The rule

Inputs: today (local calendar day), `weekStart` (first day of the week, 0 Sunday to 6 Saturday) and `weekendStart`
(the first rest day after a working day: Saturday for a Monday to Friday week, Friday for a Sunday to Thursday week).

1. **Today**: today.
2. **Tomorrow**: today + 1.
3. **Weekend**: the first `weekendStart` day strictly after today. On the weekend itself this is the next one.
4. **Next week**: the first `weekStart` day strictly after today (the start of the following week).
5. **No two tiles on one day.** Tiles take their days in the order above; a tile whose day an earlier tile already
   holds moves forward **one day at a time** until its day is free. So the Weekend tile stays inside the weekend and the
   Next week tile inside the first days of that week. Example: Friday, weekend from Saturday: Tomorrow is Saturday, so
   Weekend is Sunday.
6. **Fixed positions.** The tiles are always shown Today, Tomorrow, Weekend, Next week (reading order of the 2 × 2
   grid, in the line's direction); only the dates beneath the names move. People tap by position. Example: Saturday,
   week from Sunday: Next week is Sunday, which is Tomorrow, so it moves to Monday Dec 7 and stays in the fourth place,
   after Weekend (Saturday Dec 12).

Each tile shows its name and, beneath it, its real date in the reader's locale and digits ("Mon, Dec 7",
"الاثنين، ٧ ديسمبر"). Only the tile whose date equals the chip's date is highlighted. The `@` typeahead menu keeps its
own list; this rule is for the popover only.

## Case table

Today is always +0 and Tomorrow +1. Columns give the Weekend and Next week tiles in days from today, their dates for
the week of Sunday, December 6, 2026 (today = the row's weekday in that week), and the order the tiles are shown in
(always the same). A `*` marks a tile moved by rule 5.

| Today | Week starts | Weekend starts | Weekend | Next week | Weekend date | Next week date | Shown |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sun | Sun | Sat | +6 | +7 | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Mon | Sun | Sat | +5 | +6 | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Tue | Sun | Sat | +4 | +5 | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Wed | Sun | Sat | +3 | +4 | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Thu | Sun | Sat | +2 | +3 | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Fri | Sun | Sat | +2* | +3* | Sun Dec 13 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sat | Sun | Sat | +7 | +2* | Sat Dec 19 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sun | Mon | Sat | +6 | +2* | Sat Dec 12 | Tue Dec 8 | Today, Tomorrow, Weekend, Next week |
| Mon | Mon | Sat | +5 | +7 | Sat Dec 12 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Tue | Mon | Sat | +4 | +6 | Sat Dec 12 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Wed | Mon | Sat | +3 | +5 | Sat Dec 12 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Thu | Mon | Sat | +2 | +4 | Sat Dec 12 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Fri | Mon | Sat | +2* | +3 | Sun Dec 13 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sat | Mon | Sat | +7 | +2 | Sat Dec 19 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sun | Sat | Sat | +6 | +7* | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Mon | Sat | Sat | +5 | +6* | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Tue | Sat | Sat | +4 | +5* | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Wed | Sat | Sat | +3 | +4* | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Thu | Sat | Sat | +2 | +3* | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Fri | Sat | Sat | +2* | +3* | Sun Dec 13 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sat | Sat | Sat | +7 | +8* | Sat Dec 19 | Sun Dec 20 | Today, Tomorrow, Weekend, Next week |
| Sun | Sun | Fri | +5 | +7 | Fri Dec 11 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Mon | Sun | Fri | +4 | +6 | Fri Dec 11 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Tue | Sun | Fri | +3 | +5 | Fri Dec 11 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Wed | Sun | Fri | +2 | +4 | Fri Dec 11 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Thu | Sun | Fri | +2* | +3 | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Fri | Sun | Fri | +7 | +2 | Fri Dec 18 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Sat | Sun | Fri | +6 | +2* | Fri Dec 18 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sun | Mon | Fri | +5 | +2* | Fri Dec 11 | Tue Dec 8 | Today, Tomorrow, Weekend, Next week |
| Mon | Mon | Fri | +4 | +7 | Fri Dec 11 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Tue | Mon | Fri | +3 | +6 | Fri Dec 11 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Wed | Mon | Fri | +2 | +5 | Fri Dec 11 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Thu | Mon | Fri | +2* | +4 | Sat Dec 12 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Fri | Mon | Fri | +7 | +3 | Fri Dec 18 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sat | Mon | Fri | +6 | +2 | Fri Dec 18 | Mon Dec 14 | Today, Tomorrow, Weekend, Next week |
| Sun | Sat | Fri | +5 | +6 | Fri Dec 11 | Sat Dec 12 | Today, Tomorrow, Weekend, Next week |
| Mon | Sat | Fri | +4 | +5 | Fri Dec 11 | Sat Dec 12 | Today, Tomorrow, Weekend, Next week |
| Tue | Sat | Fri | +3 | +4 | Fri Dec 11 | Sat Dec 12 | Today, Tomorrow, Weekend, Next week |
| Wed | Sat | Fri | +2 | +3 | Fri Dec 11 | Sat Dec 12 | Today, Tomorrow, Weekend, Next week |
| Thu | Sat | Fri | +2* | +3* | Sat Dec 12 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Fri | Sat | Fri | +7 | +2* | Fri Dec 18 | Sun Dec 13 | Today, Tomorrow, Weekend, Next week |
| Sat | Sat | Fri | +6 | +7 | Fri Dec 18 | Sat Dec 19 | Today, Tomorrow, Weekend, Next week |

## Notes for other apps

- Count days on the local calendar (add calendar days, never 24 hours), so a daylight-saving change cannot shift a tile.
- `weekStart` and the working days come from the reader's settings; with no setting,
  Arabic uses a Sunday to Thursday week (weekend from Friday), other languages Monday to Friday (weekend from Saturday).
- The tile names: Today / اليوم, Tomorrow / غدا, Weekend / نهاية الأسبوع, Next week / الأسبوع القادم.
