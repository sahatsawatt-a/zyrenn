# Steps

**Where to find it:** Menu > **Workflows** > open a workflow > the step list on the left. If the list is hidden, press **Add step** at the top left of the canvas.

Add the next step from the **+** at the end of a step on the canvas, and pick it from the step list on the left, grouped by what it works with. **Find a step**, at the top of the list, searches it. Many services can be reached, so press **Choose** beside **Services** and tick the ones you use: only those are listed, on every device. A search still says how many steps match in the others, and shows them when you ask. A step's own settings open in a panel on the right when you press the step. Each step does one thing; each call to a service is a step of its own, so a run shows which call did what.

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

| Group  | Steps                                                                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat   | Write in a room, Read a room, Find or make a room                                                                                                                |
| Tables | Find rows, Add a row, Change a row                                                                                                                               |
| Drive  | Save to Drive, Find files, Read a file, Make a link to a file, Make a PDF from HTML                                                                              |
| AI     | Ask AI: a model of your own or a hosted one, with pictures if it can see                                                                                         |
| Code   | List the files, Split into pieces, Fingerprint, Find alike pieces, Find copies (jscpd): on a codebase's zip in the Drive, as GitHub: read a repository gives one |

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

## Copies in code

**Code: find copies (jscpd)** looks for code written twice in a codebase: the same run of code, in one file or in two. It is the count the jscpd tool gives when it is run by hand. Give it the codebase's zip from **GitHub: read a repository** (or one in the Drive), and narrow it with **Only** and **Not** as the other Code steps take them.

It gives out how much is copied, as a percent of the lines and for each language, the longest copies with both places they are in and their code, a report to read or hand to **Ask AI**, and a file in the Drive with every copy. Set **Too much above** to a percent, and **over** is true when there is more than that: follow it with **If** to open a ticket or send a message when copies grow.

**At least** (lines) and **And at least** (tokens) say how long a copy must be; **Compared** says whether comments count. To find copies whose names were changed, use **Code: fingerprint** and **Code: find alike pieces** instead.

A large codebase can be too much for it: it then says so, and keeping to part of it with **Only** helps.

## When a step fails

**Where to find it:** Menu > **Workflows** > open a workflow > press a step on the canvas > **More**, at the foot of its panel on the right > **If it fails**.

A step that fails is first tried again if it says so and the trouble may pass. When its tries are over, **If it fails** decides:

- **Stop the run**, the usual. The run fails.
- **Carry on, passing on what went wrong**: the run goes on down the step's usual way, for the steps after it to deal with. They read the words as `input.error`.
- **Take its error path**: the run goes a different way, and the usual way is skipped.

### An error path

Choose **Take its error path** and a red dot, called **on error**, appears on the step. Press the **+** beside it for a new step, or draw a line from the dot to a step already there. The line is dashed and red, and only a failure follows it. A step on it reads what went wrong:

| Formula               | What it is                                           |
| --------------------- | ---------------------------------------------------- |
| `{{ input.message }}` | The words of the failure (`input.error` is the same) |
| `{{ input.step }}`    | The name of the step that failed                     |
| `{{ input.key }}`     | Its key                                              |
| `{{ input.attempt }}` | Which try it failed on                               |

Further along the path, read them as `{{ node("key").message }}`, with the key of the step that failed.

The run counts as succeeded when the path ends, so it isn't sent to you as a failure unless you ask for that: see below. If a step on the path fails too, the run fails there, unless that step has an error path of its own. A line back to an earlier step isn't allowed, as with any step.

A step set this way with nothing joined to the dot can't be run or published until something is, or until **If it fails** is changed. Changing it back takes the red dot and its lines away.

### Be told when the path is taken

**Where to find it:** the same step's **More** > **If it fails** > **Take its error path** > the switch **Also tell me, as for a failed run**, under the words about the red dot. It only shows once **Take its error path** is chosen.

It's off at first, so a step that takes its path tells no one. Switch it on, and each time the step fails and its path is taken you get a message, as for a failed run. It names the step and what went wrong. It comes in the chat room **Workflow alerts**, under Menu > **Chat** in your own space. For a project's workflow it goes to whoever the workflow acts as.

As with a failed run, a run you start by hand isn't sent, and a step that keeps failing is sent once every half hour at most. The run still counts as succeeded. Turn the switch on before you publish: a published version keeps the choice it had.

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

## How a step tries again

Under **More** in a step's settings, **Set how it tries again** sets how many more times it tries, up to 10, and how many seconds it waits between tries, up to an hour. Left off, it tries twice more, waiting longer each time.

This is only for trouble that may pass, such as a service that's busy or can't be reached. A service saying how long to wait comes first. A step that may have already done its work isn't sent again unasked, whatever this says.

An **HTTP request** step also has **Waits for an answer**: from 1 to 120 seconds, 30 if left alone.
