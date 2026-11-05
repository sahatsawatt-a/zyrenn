# Other views of a table

**Where to find it:** Menu > **Tables** > open a table > the row of view buttons at the top right of the bar above the rows: **Grid**, **Gallery**, **Board**, **Calendar**, **Chart** and **Map**. In a project, switch to the project at the top of the menu first.

The grid is where you type. The other views show the same rows in another shape, to read them at a glance. They are for looking: to change a row, go back to **Grid**. The view you pick is remembered for you, table by table. On a narrow screen the buttons show only pictures.

Some views need a kind of field in the table, and their button is missing until the table has one:

| View         | Shown when the table has               | Good for                                |
| ------------ | -------------------------------------- | --------------------------------------- |
| **Gallery**  | Always shown                           | Rows as cards, with a picture on each   |
| **Board**    | A **Select** or **Multi-select** field | Rows in columns by status               |
| **Calendar** | A **Date** field                       | Rows on the days they fall on           |
| **Chart**    | Always shown                           | Numbers as bars, a line or a pie        |
| **Map**      | A **Location** field                   | Rows as pins (see See a table on a map) |

If the field a view needs is taken away, its button goes and the table shows the grid.

Under the bar, a grey strip above the rows holds the view's own choices. Each starts on the first field that suits it, so a view shows something the first time you open it. Change a choice and the view follows.

## Gallery

Each row is a card. The strip has two choices:

- **Name** is the field whose words head each card. It starts on the first Text field.
- **Picture** is the field that holds the picture. It can be a **Link**, **Text**, **Long text** or **Formula** field whose value is the address of a picture: a file from your Drive, or a web address ending in .png, .jpg, .gif, .webp, .avif or .svg. A card with no picture just has no picture on top. Choose the entry in the list that shows only a dash to show none.

Under its name a card shows up to three more fields, with their labels.

For example, a table of Recipes with a Name, a Photo (a Link field holding Drive pictures), Time and Cost shows a card per recipe, with the photo on top, the name, and Time and Cost below.

## Board

Each row is a card in a column, one column for each choice of a **Select** or **Multi-select** field, in the order the choices are set in the field. Rows with no choice go in a column called, for example, **No status**. A row with several choices appears in each of its columns. Each column shows how many cards it holds.

- **Group by** picks which Select or Multi-select field makes the columns. If the table has none, there is no **Board** button. If none is chosen, the view says **Choose a column to group by.**
- **Name** is the field whose words head each card.

For example, a Tasks table with a Status field of To do, Doing and Done shows three columns. The row "Book the flights", with Status Doing, is a card in **Doing**. You can't drag a card to another column here: change its Status in the grid.

## Calendar

Each row is on the day its date falls on, in a month at a time, with the weeks starting on Monday. A day that holds more than three rows shows **+2 more** and so on. The arrows beside the month's name, at the top left of the view, go to the month before and the month after. It opens on the month of the earliest row, or this month if no row has a date.

- **Date** picks which **Date** or **Formula** field places the rows. If none is chosen, the view says **Choose a date column for the calendar.**
- **Name** is the field shown on each day for the row.

On a phone the calendar is a list of the month's days that have something, and says **Nothing this month.** when none do.

For example, a Trips table with a Date field called Departs puts "Kyoto" on 3 December and "Chiang Mai" on 20 December. Rows with an empty date are not shown.

## Chart

The rows drawn as bars, a line or a pie. The strip has four choices:

- **Chart** is **Bars**, **Line** or **Pie**.
- **Along the bottom** is the field that names each place on the chart: words, choices or days. Pick the field you group by, such as a Select field or a Date field.
- **Numbers…** is a button that opens a list of fields to tick. It lists the number kinds: Number, Decimal, Currency, Percent, Rating and Formula. Tick up to four; only the first four are drawn. It starts on the first number field in the table.
- **Rows that share** says what to do when several rows have the same place along the bottom: **Added up**, **Averaged** or **Counted**. **Counted** ignores the numbers and draws how many rows there are.

A line suits numbers or dates along the bottom. A pie suits one number field and at most four parts, none below zero. If the data doesn't fit, it is drawn as bars and a short line says why, for example **A pie is for 4 parts or fewer: drawn as bars.** Before anything can be drawn the chart says **Choose a column to go along the bottom.** or **Choose a number column to draw.**

For example, a Budget table with a Category field and a Cost field: choose **Pie**, **Along the bottom** Category, **Numbers…** Cost, **Rows that share** **Added up**, and each slice is what one category costs.
