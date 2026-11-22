# Formulas

**Where to find it:** Menu > **Tables** > open a table > **Field** in the bar above the rows > choose the kind **Formula**. Parameters are in the line just under that bar.

A **Formula** field works out a value for each row, the way a spreadsheet does. To write one, press **Field**, give it a **Name**, choose **Formula** as its **Kind**, then type in the **Formula** box. To change one later, click the field's name in the header row. Name another field by its name, or in brackets by its label when the label has spaces in it:

```markdown
cost * nights
[Cost (THB)] / people
if(paid, 0, cost)
```

## Help while you write one

You don't have to know the field names or the functions by heart. The **Formula** box helps as you go:

- **The fields, above the box:** click one and it goes in where the cursor is, written as the formula reads it, such as `[Price]`. Parameters are there too, with a dashed edge.
- **Suggestions as you type:** start a field's name, a parameter or a function, and the ones that fit appear under the box. Click one, or press **Tab** for the first.
- **"Did you mean":** a name the table doesn't have is underlined in red, with the field it was most likely meant to be, such as _No field called "Qyt": did you mean Qty?_ Click the name to put it right.
- **What it comes to:** before you save, a small list shows what the formula gives on the table's first five rows. A row that can't be worked out says why, such as dividing by nothing.
- **Start from an example:** while the box is empty, a few formulas made with your table's own fields are offered, such as **[Price] × [Qty]**, **Total with 7% VAT** and **✅ if done, otherwise ⏳**.
- **Build from plain words:** pick **Add up a column**, **Average of a column**, **Percent of…**, **Round to … places**, **If … then … otherwise …**, **Days between two dates** or **Join text**. Fill in the small form, and **Use this** writes the formula for you. When the box already has something in it, the new part goes in where the cursor is (**Round** can round the whole formula).

The text in the box is still yours to write as you like, and **Enter** still saves. **How formulas are written**, under the box, opens the short help.

## Functions

| Function                                     | Gives                                               |
| -------------------------------------------- | --------------------------------------------------- |
| `if(test, yes, no)`                          | One of two values                                   |
| `sum`, `avg`, `min`, `max`, `count`          | Over the values given, or a whole column            |
| `round(number, places)`                      | Rounded, to so many places                          |
| `floor`, `ceil`, `abs`                       | Down, up, and without its sign                      |
| `coalesce(values…)`                          | The first that is not empty                         |
| `filter(list, tests)`                        | Only the items that pass                            |
| `number(text)`, `text(value, format)`        | One into the other                                  |
| `upper`, `lower`, `len`                      | Capitals, small letters, length                     |
| `starts(text, with)`, `contains(text, part)` | Whether it does                                     |
| `item(list, n)`                              | The nth item, counting from 1; from the end below 0 |
| `date("2026-12-03")`, `date(y, m, d)`        | A date                                              |
| `today()`                                    | Today                                               |
| `year`, `month`, `day`, `weekday`            | Parts of a date                                     |
| `days(from, to)`                             | The days between two dates                          |

Comparisons (`>`, `<`, `=`), `and`, `or` and `not` work as you would expect.

## Parameters

**Parameters** are named values every formula in the table can use: a rate, a tax, a date. They sit in a line under the bar above the rows, after the word **Parameters**. Press **Add**, type a name such as `rate` and a value such as `5`, then press **Add parameter**. Now write `cost * rate`. To change or **Remove** one, click it in the line. Change the parameter, and every row follows. In a project where you are a viewer you can see the parameters but not change them.

## Other tables and trips

A formula can reach another table, or a trip, by its title:

| Write                                     | Gives                                       |
| ----------------------------------------- | ------------------------------------------- |
| `sum(table("Budget").cost)`               | The Budget table's Cost column, added up    |
| `trip("Kyoto").day(day).cost`             | What this row's day of the Kyoto trip costs |
| `trip("Kyoto").total_cost`                | What the whole trip costs                   |
| `trip("Kyoto").stay("Hotel Gion").nights` | Nights at one hotel                         |

A note can show the same formulas in a sentence: in a note, type **/value** and write the formula. See Notes, then Live values.

:::callout 💡
A formula that cannot be worked out for a row says what went wrong in its cell, such as a field it cannot find. When you save a formula the table can't read, the box stays open and says why under the **Formula** box.
:::
