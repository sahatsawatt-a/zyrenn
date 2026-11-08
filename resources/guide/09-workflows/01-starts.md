# What starts a workflow

**Where to find it:** Menu > **Workflows** > open a workflow > the first step on the canvas. Press it, and its panel opens on the right.

The first step of a workflow says when it runs. Choose it when the workflow is made: press **Add step** at the top left of the canvas, or use the step list on the left, and look under **Start a run** or type in **Find a step**. Change its settings in the panel on the right of the workflow, which opens when you press the step.

## Run by hand

Runs when **Run** is pressed, in the bar along the top of the workflow. Give it **Test data**, in the step's panel, such as `{"customer": "Ada", "total": 120}`: the run starts with that, as if it had come in. Every workflow can be run this way while it is being made, whatever starts it once it is switched on.

## On a schedule

Runs at a time: every hour, weekdays at 9:00, the first of the month. In the step's panel, **When** offers the usual ones; **Something else…** lets you pick your own, with nothing to write:

- **How often:** every few minutes (every 1, 2, 5, 10, 15, 20 or 30), every hour (at a minute past it), every day, on some days of the week, or once a month. Then the days, ticked (Mon to Sun), and the time.
- **Pick each part (any schedule):** for anything else, pick each part on its own: the minutes, the hours, the days of the month, the months and the days of the week. Each can be **Every one**, **Every so many**, **Only these** (ticked) or **From … to …**. Ticking 8, 12 and 17 under the hours, for example, runs it three times a day.

- **Once, on a date:** for a run on one day only, such as 3 March 2027 at 9:00: pick the date on the calendar, then the hour and minute. It runs that once, in the schedule's time zone, and never again. If the app wasn't running at that minute (the computer asleep, say), it runs as soon as it can within a day, and its run says it was late. Once past, the words under the schedule say whether it ran, ran late, or was missed. A schedule can mix it with other times.
- **+ Add another time:** a schedule can run at several times, each picked the same way, such as weekdays at 8:15 and every day at 17:30. Each time is a row with **Remove**; two times that fall in the same minute run it once.

What you pick is written as the schedule's cron line for you. **As a cron line**, folded under the choices, shows that line and lets you write it yourself; a line the choices can't say stays a line, with **Pick one instead** to start again by picking. Choose the **Time zone** the schedule is read in, in the same panel.

Under it, the schedule is read back in a few words, such as "Weekdays at 9:00", "Every 15 minutes, weekdays" or "Every 5 minutes, 9:00–9:30", with its next three runs in its time zone. A line that isn't a schedule is pointed out in red at once.

## Messages

| Start             | Runs when                          | Set up with (in the step's panel) |
| ----------------- | ---------------------------------- | --------------------------------- |
| Chat message      | Someone writes in a chat room here | The room                          |
| Telegram message  | Someone writes to your bot         | The bot's connection              |
| LINE message      | Someone writes to your channel     | The channel's connection          |
| WhatsApp message  | Someone writes to your number      | The number's connection           |
| Instagram message | A message comes to your account    | The account's connection          |
| Instagram comment | Someone comments on a post         | The account's connection          |
| Threads reply     | Someone replies on your profile    | The profile's connection          |

Telegram and LINE can also take messages only from groups, or only those starting with words of your own, such as `/order`. Both are choices in the step's panel.

**When messages come quickly**, in the same panel, chooses what happens when one person writes several at once: each starts a run at once; one at a time, in order; or only the latest, which stops the runs still going for that chat.

## Webhook

Runs when another service calls the workflow's own address. Its panel shows the address to give that service, and can check that a call really came from it with a signing secret.

## When run by another workflow

Runs when another workflow hands it work, with **For each**: once for each item of a list. Add the **For each** step in the other workflow, from the step list on the left. See Steps.

:::callout 💡
Nothing but Run starts a workflow until it is **published** and **switched on**, with **Publish** and the **Off** / **On** switch in the bar along the top. See Publish and switch on.
:::

## When a table changes

**A row changes in a table** starts a run when a row is added, changed or deleted. Pick the table and which of those you want.

The run gets `trigger.event`, `trigger.row` and `trigger.table`, so a later step can write `{{ trigger.row.name }}`. A deleted row is given as it was.

A row added or changed counts after 20 seconds with no more typing, so filling in a row starts one run with what you typed in the end. A workflow writing to the table it watches doesn't start itself, so it can't loop.

For example: when a row is added to **Orders**, make its receipt as a PDF and send it.

## When a file comes in

**A file comes into the Drive** starts a run when a file arrives, whether it was uploaded, saved by another workflow or taken from an email. Choose a folder to watch, which includes the folders inside it, and a kind of file if you only want pictures or PDFs. Leave the folder empty to watch the whole Drive, which also includes films of browser checks.

The run gets `trigger.file`. Give `{{ trigger.file.ref_id }}` to **Read a file** to see what's in it.

## Replacing the first step

A new workflow begins with **Run by hand**, and the step list offers **Start a run** at its top until you've used that step. If you add another trigger while that first step is untouched, the new trigger takes its place. If you've joined **Run by hand** to a step or given it test data, it stays. **Run**, in the bar along the top, only shows on a workflow that has **Run by hand**, so add it back from the step list if you want to run the workflow yourself.
