# Runs

**Where to find it:** Menu > **Workflows** > open a workflow > **Runs**, in the bar along the top. It opens a panel along the foot of the page.

**Run**, in the same bar, runs the workflow from its **Run by hand** step, with its test data. **Run** only shows on a workflow that has that step. Every run, however it started, is listed under **Runs**: in the panel that opens, press its **History** tab. The panel's other tabs are **Run**, the run being looked at, and **Activity**, who published, switched on or ran the workflow by hand.

## Read a run

Press a run in the **History** tab to go through it step by step in the **Run** tab. Press a step's row to open it. Each step shows what went into it beside what it gave out, and whether it worked.

![A run, with one step opened to show its input beside its output](/images/guide/workflows-run.png)

## When a run fails

Find the step that failed, marked in the **Run** tab: press it, and its input is on one side and what went wrong on the other. Pressing a step in the list also selects it on the canvas above. Put the step right, then run again.

A step can be set to carry on when it fails, passing on what went wrong: see Steps.

## Runs that wait

A run on a **Delay** or waiting for an approval stays in the list until it is done. A step asking for approval shows in the **Run** tab with **Approve** and **Reject** buttons and a box for a note, for those who can edit the workflow. **Stop**, at the right of the panel's top row, ends a run that is still going. Publishing again does not change it: a run always finishes as the version it started with.
