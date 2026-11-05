# Steps

**Where to find it:** Menu > **Workflows** > open a workflow > the step list on the left. If the list is hidden, press **Add step** at the top left of the canvas.

Add the next step from the **+** at the end of a step on the canvas, and pick it from the step list on the left, grouped by what it works with. **Find a step**, at the top of the list, searches it. A step's own settings open in a panel on the right when you press the step. Each step does one thing; each call to a service is a step of its own, so a run shows which call did what.

## Flow

| Step             | Does                                                                            |
| ---------------- | ------------------------------------------------------------------------------- |
| If               | Goes one of two ways, on a formula such as `trigger.total > 100`                |
| Switch           | Goes down the first of several named ways whose formula is true, or "otherwise" |
| Merge            | Brings ways back together: once all have come, or with the first                |
| For each         | Runs another workflow once for each item of a list, a few at a time             |
| Delay            | Waits: minutes, hours, or days                                                  |
| Ask for approval | Asks someone, and waits for a yes or a no                                       |

## Data

| Step     | Does                                                           |
| -------- | -------------------------------------------------------------- |
| Set data | Gives out values of your own, worked out from what came before |
| Run code | Runs JavaScript you write. See Run code                        |
| Log      | Writes a line in the run's log                                 |

## In the app

| Group  | Steps                                                                               |
| ------ | ----------------------------------------------------------------------------------- |
| Chat   | Write in a room, Read a room, Find or make a room                                   |
| Tables | Find rows, Add a row, Change a row                                                  |
| Drive  | Save to Drive, Find files, Read a file, Make a link to a file, Make a PDF from HTML |
| AI     | Ask AI: a model of your own or a hosted one, with pictures if it can see            |

## Outside

| Group                        | Steps                                                            |
| ---------------------------- | ---------------------------------------------------------------- |
| Web                          | HTTP request; search the web with SerpApi or Tavily              |
| Telegram                     | Send, send a file, get a file, and the rest of what a bot can do |
| LINE                         | Reply, push, who wrote, get a file, rich menus                   |
| WhatsApp                     | Send, and get a file                                             |
| LinkedIn                     | Post: words, a link, pictures, a video, a document or a poll     |
| Facebook, Instagram, Threads | Post, and answer comments                                        |

A step that talks to a service uses a **connection**: that service's key, saved once. See Settings and AI clients.

## Make a PDF

**Make a PDF from HTML** draws a page of HTML as a PDF and keeps it in the Drive: a receipt, a report, a letter. Write the page in the step, choose the paper, and give it a name and a folder. It gives out the file, ready to send.

What a formula such as `{{ trigger.row.name }}` gives is escaped, so a value can't break the page. To keep your page safe, it's drawn with no network and no scripts. Links to outside pictures and fonts won't load, so a picture has to be inside the page as a `data:` address.

## When a step fails

**If it fails**, in the step's panel on the right, under the fold called **More** at its foot, chooses: stop the run, or carry on and pass on what went wrong, for the steps after it to deal with.

## Work on a list without code

**Work on a list**, a step under **Data** in the step list, takes a list from an earlier step, such as `node("find").rows`, and does one of these:

| Do                          | What it gives out                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| **Keep those that match**   | The items whose part is, isn't, contains, is more or less than a value, is filled or empty |
| **Sort**                    | The items in order, numbers before words                                                   |
| **Take the first few**      | The first items, as many as you say                                                        |
| **Keep some parts of each** | Each item with only the parts you name                                                     |
| **Add up**                  | The total, count and average, and the same for each group if you name a part to group by   |

## Tables and notes

These are steps in the step list too, under the **Tables** and **Notes** groups.

- **Delete a row** removes a row from a table, by its id.
- **Read a note** gives out a note's title and its words as Markdown, found by title or ref_id.
- **Find notes** gives out the notes whose title has some words, latest first.
