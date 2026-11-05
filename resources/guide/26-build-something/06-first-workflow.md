# Build a workflow

You'll make a workflow that runs every morning, finds rows in a table, adds them up, and writes the total in a note. It needs no outside service.

## What you'll build

```mermaid
flowchart LR
    A[On a schedule] --> B[Find rows]
    B --> C[Keep the paid ones]
    C --> D[Add up the total]
    D --> E[Add to a note]
```

If the table holds these rows:

| Status | Total |
| ------ | ----- |
| paid   | 300   |
| open   | 50    |
| paid   | 100   |

the note gets the line `Paid today: 400 baht`, because the open order is left out.

## Set up a table

1. Open **Tables** and make one called `Orders`.
2. Add a field `Status`, a number field `Total`, and a few rows.

## Build the flow

![A workflow's steps joined on its canvas](/images/guide/workflows-steps.png)

1. Open **Workflows** and start a new one. It begins with **Run by hand**.
2. Add **On a schedule**, with the time you want. It takes the place of the untouched **Run by hand**.

To test by hand while building, keep **Run by hand** instead, and add the schedule at the end.

3. Add **Find rows**, and choose `Orders`.
4. Add **Work on a list** after it. Set **Items** to `node("find").rows`, **Do** to **Keep those that match**, **Part** to `Status`, and **Value** to `paid`.
5. Add another **Work on a list**. Set **Do** to **Add up**, and **Part** to `Total`.
6. Add **Add to a note**. Write its words with what came before, such as `Paid today: {{ node("total").total }} baht`.

## Try it

Press **Run**, and open each step to see what went in and came out. This is how you find problems: look for the first step that gave out the wrong thing.

## Switch it on

**Publish** it, then switch it **On**. See [Publish and switch on](/guide/workflows/publish).

## Tips

- Name each step's key clearly, because later steps refer to it.
- Test with a small amount of data first.
- Add an approval before anything that sends messages or spends money.
- A failed step shows on your [Dashboard](/guide/dashboard).

## Next

- Start from a message instead. See [What starts a workflow](/guide/workflows/starts).
- See [Steps](/guide/workflows/steps) for what else is available.
