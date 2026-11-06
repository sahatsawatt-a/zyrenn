# Tables

**Where to find it:** Menu > **Tables**. Press **New table**, or open a table from the list. In a project, switch to the project at the top of the menu first.

A table is rows and columns, like a spreadsheet, where each column (a **field**) holds one kind of value: text, a number, a date, a choice from a list, a place on the map.

<video src="/images/guide/tour-table.webm" title="Show me: Start a table"></video>

![A budget table, with a sum under its Cost column](/images/guide/tables.png)

**Change your mind?** Press **Ctrl+Z** to take back your last change, and **Ctrl+Shift+Z** to do it again, or use the arrows beside **Export**. This covers typing in a cell, adding or deleting rows, a field's name, choices and whether it's shown, and colour rules. Only your own changes go back, so anyone working with you keeps theirs. Deleting a field or changing its type can't be undone.

## In short

- Press **New table**, at the top of the Tables list, then give the table a name at the top of the page. Add fields with **Field**, and rows with **Row**. Both are at the right end of the bar above the rows.
- A **Formula** field works out a value for each row; **Parameters**, in the line under that bar, are values all of them share.
- A number field can show its sum, average, smallest, largest or count under the column. Choose it in the field's own dialog, under **Under the column**.
- **Search rows**, **Filter** and **Sort**, in the same bar, find what you need; **Export** downloads a CSV.
- **Views**, at the top right, saves a set of filters, sort and fields under a name, to come back to with one click.
- **Colour rules**, the palette button in that bar, colour a cell or a whole row when its value fits a test.
- A table with a **Location** field can be seen as a map, from the view buttons at the top right of the bar.
- In a project, everyone sees each other's changes as they are made.

| To learn about                                          | Read                                                   |
| ------------------------------------------------------- | ------------------------------------------------------ |
| Every kind of field, and rows                           | [Fields](/guide/tables/fields)                         |
| Formulas, functions and parameters                      | [Formulas](/guide/tables/formulas)                     |
| Search, filter, sort, saved views, colour rules, export | [Search, filter and sort](/guide/tables/find-and-sort) |
| Pins on a map                                           | [See a table on a map](/guide/tables/map-view)         |
| Cards, a board, a calendar, a chart                     | [Other views of a table](/guide/tables/views)          |

## At the top of a table

The title is at the top left: click it to rename the table. The line beside it says whether your changes are saved. At the top right are **Views**, the pictures of who else has it open, the copy button (it copies the table's reference) and the bin, which asks before it deletes the table.

In a project where you are a viewer, the line says **View only**. You can read the table, but the buttons for changing it are switched off, and the bin and **New table** are not shown. **Views**, beside the table's name, still works, so you can switch between the views others have saved.

:::callout 💡
A note can show a number from a table that stays up to date: type **/value** in the note and write it as a formula, such as `sum(table("Budget").cost)`.
:::
