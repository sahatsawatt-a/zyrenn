# Live values

**Where to find it:** Menu > Notes > open a note > type / and pick Live value.

**/value** puts a number in a sentence that is worked out each time the note is read, from a table or a trip. It stays right as the table or trip changes.

A live value is a formula between double braces. Reach a table (Menu > Tables) or a trip (Menu > Trips) by its title:

| Write                                        | Gives                                     |
| -------------------------------------------- | ----------------------------------------- |
| `{{ sum(table("Budget").cost) }}`            | The sum of the Budget table's Cost column |
| `{{ count(table("Guests").name) }}`          | How many guests there are                 |
| `{{ trip("Kyoto").day(2).cost }}`            | What day 2 of the Kyoto trip costs        |
| `{{ trip("Kyoto").total_cost }}`             | What the whole trip costs                 |
| `{{ trip("Kyoto").nights }}`                 | How many nights it has                    |
| `{{ round(sum(table("Budget").cost) / 4) }}` | Each of four people's share               |

Click a live value in the text to change its formula. One that cannot be worked out, such as a table that has been renamed, shows what went wrong in red.

## Help while you write one

The box a live value opens in helps as you go:

- **Your tables and trips, above the box:** click one to put in `table("Budget")` or `trip("Kyoto")`.
- **Suggestions as you type:** inside `table("…")` or `trip("…")` your titles are offered; after `table("Budget").` its columns; after `trip("Kyoto").` what a trip gives, such as `total_cost` or `day(1).cost`. Press **Tab** for the first.
- **"Did you mean":** a title you haven't, a column the table hasn't, or a part a trip hasn't is underlined in red, with the one it most likely meant. Click it to put it right.
- **What it comes to now:** under the box, before you press Done.
- **From a table or trip:** builds one a step at a time. Choose a table or a trip. For a table, choose **Add up**, **Average**, **Count**, **Smallest** or **Largest** and a column. For a trip, choose what of it, such as what it all costs, its nights, or a day's cost or date. **Use this** writes the formula.

**Enter** keeps it, as before.

Formulas here are the same as a table's formula fields: see Tables.
