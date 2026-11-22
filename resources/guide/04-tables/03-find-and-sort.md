# Search, filter and sort

**Where to find it:** Menu > **Tables** > open a table > the bar above the rows. **Search rows**, **Filter**, **Sort** and **Fields** are on its left, **Export**, **Field** and **Row** on its right.

## Search

**Search rows**, the box at the left of the bar, looks through every field at once, and shows only the rows that match. The small cross in the box clears it.

## Filter

**Filter**, in the bar, opens a small box headed **Show rows where…**. Press **Add a filter**, then choose a **Column**, how it compares and a **Value**. A filter shows only the rows where a field meets a test. Add as many as you need; a row has to meet them all. The button shows how many you have. **Clear all** removes them, and the bin beside a filter removes that one.

| Test                       | For                           |
| -------------------------- | ----------------------------- |
| contains, does not contain | Words in a text field         |
| is, is not                 | One value exactly             |
| >, <                       | Numbers and dates             |
| is empty, is not empty     | Whether it has been filled in |

### Any of these, or groups

A plain list of filters shows the rows that meet them all. When you need something like "over 100, and either done or a roof job", the same box can do that too.

**Where to find it:** Menu > **Tables** > open a table > **Filter** in the bar above the rows > **Any of these, or groups**, at the bottom right of the box.

- **Rows must meet All or Any** chooses how the filters in the box join. The word between them, **AND** or **OR**, says which it is.
- **Add a group** adds a box of its own, with its own **All** or **Any**. **Add a condition** adds to that group. A group counts as one condition among the others, and a group can't hold another group.
- A condition with nothing typed in it yet is left out, so rows don't vanish while you fill it in. This applies once you are using **Any** or a group. In a plain list, a test with nothing typed still counts, as it always has.
- The number on **Filter** counts every condition, including those in groups. **Clear all** removes them and puts the box back to a plain list. **Just the list** does this too, when you haven't used **Any** or a group.

The grid, the other views, the count of rows, the sums under columns and **Export** all show the same rows. Filters stay only until you leave or reload the page, unless you save them in a view.

## Sort

**Sort**, in the bar, opens a box headed **Sort rows by**. Pick a column, then choose **A → Z** (low to high) or **Z → A** (high to low). The button then shows the column's name and an arrow; **Clear** in the box puts the rows back. A field's own menu sorts by it too: point at the field's name in the header row, open the small arrow at its right edge and choose **Sort ascending** or **Sort descending**. Empty cells go last.

## What is shown

- **Fields**, in the bar, shows and hides fields. Tick or untick a field in its list, or use **Find a field** to look for one.
- **Row height** is the button in the bar that reads **Compact**, **Normal** or **Spacious**, whichever is on now. Press it to choose another.
- The sums under columns count only the rows on show, so a search or a filter narrows them. The count of rows, such as **3 of 12 rows**, is at the right of the bar.

## Saved views

A saved view gives a name to what's on screen, so you can come back to it with one click: its filters, its sort, which fields are hidden, and whether it's the grid, a gallery, a board, a calendar, a chart or a map. Everyone who can see the table can use it.

**Where to find it:** Menu > **Tables** > open a table > **Views**, at the top right beside the table's name. It shows the name of the view that's on.

- **To save one,** set things up as you want them, press **Views**, type a name where it says **Name what's on screen**, and press **Save**. Two views of a table can't share a name.
- **To use one,** press **Views** and click its name. **The whole table** leaves it, with no filters or sort and the fields as the table keeps them.
- **To change one,** change the filters, sort, fields or view while it's on. A small dot appears on the button. Press **Views**, then **Update**. If you don't, the view stays as it was saved, and clicking its name again brings it back.
- **To rename or delete one,** use the pencil or the bin beside its name. Deleting asks first, and removes it for everyone.
- **To open the table on one,** press the star beside its name. The table then opens on that view for everyone, and a filled star shows which it is. Press the star again to stop. Only one view can be the default.

Hiding a field while a view is on only changes what that view shows. With no view on, **Fields** hides the field for everyone, as it always has. A view that names a field since deleted carries on without it. Search isn't kept in a view.

In a project, viewers can use views and **The whole table**, but can't save, change or delete them. Nothing a viewer does changes a view for anyone else. A view you've switched to lasts until you leave or reload the page: the table then opens on its default, if it has one. Views aren't used by a table shown in a note, which has its own choices.

## Colour rules

Colour rules are for when you want a table to point things out by itself: every overdue date in red, every row over budget in amber. Everyone who can see the table sees the same colours.

**Where to find it:** Menu > **Tables** > open a table > the palette button in the bar above the rows, after **Fields**. The button shows how many rules there are.

Press **Add a rule**, then choose a **Column** and when the rule applies, type the value, and pick a colour. Then choose **Cell** to colour only that field's cell, or **Whole row** to colour the row.

| When         | Colours it when the field                                           |
| ------------ | ------------------------------------------------------------------- |
| is           | Holds exactly this; a number or a date counts however it is written |
| contains     | Has these words in it                                               |
| is more than | Comes after this number or date                                     |
| is less than | Comes before this number or date                                    |
| is between   | Falls between two numbers or dates, both included                   |
| is empty     | Has not been filled in                                              |
| is not empty | Has been filled in                                                  |

- **The first rule that fits wins.** Each cell takes its colour from the first rule in the list that fits it. A cell rule above a whole-row rule keeps its cell, and a whole-row rule above it takes the cell too. The up and down arrows on a rule move it.
- **A rule still being filled in colours nothing,** so nothing flashes while you type.
- **A rule goes when its field does.** Deleting a field removes the rules on it. Hiding a field doesn't: a whole-row rule on a hidden field still colours the row.
- **Undo works.** The arrows beside **Export** take a change to the rules back, one at a time.
- A selected row shows as selected instead of its row colour.

In a project, only owners and editors can change the rules. Colours show in the grid, and in a table shown in a note when its view is **Table**, even if the note leaves out the field the rule reads. The other views, such as **Gallery** and **Board**, don't show them.

## Export

**Export**, at the right of the bar, downloads the rows on show, with the fields on show, as a CSV file for a spreadsheet. On a narrow screen the button is only a download arrow.

## Bring rows in from a file

**Import**, in the bar, takes a CSV or tab-separated file, or a spreadsheet: Excel (.xlsx, .xls), OpenDocument (.ods) or Numbers, from your device or with **From the Drive**. A spreadsheet of several sheets asks which **Sheet** comes in. Its first line is read as the names of its columns. If the file has no names at the top, untick **The first row holds the column names**. The first line then comes in as a row too, and the file's columns go into the table's fields in order (Column 1 into the first, and so on).

- Each column in the file is matched to a field of the same name. Choose another field, **A new field**, or **Leave out** beside each.
- Dates are read day first, as in 5/11/2026. Buddhist years come back to the same day, so 5/11/2569 is the same date.
- A value that doesn't fit its field, such as words in a number field, stays empty. It tells you how many before anything is added.

The rows go at the end, up to 20,000 from one file. **Undo** takes them all back at once.
