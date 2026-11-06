# Runs

**Where to find it:** Menu > **Workflows** > open a workflow > **Runs**, in the bar along the top. It opens a panel along the foot of the page.

**Run**, in the same bar, runs the workflow from its **Run by hand** step, with its test data. **Run** only shows on a workflow that has that step. Every run, however it started, is listed under **Runs**: in the panel that opens, press its **History** tab. The panel's other tabs are **Run**, the run being looked at, and **Activity**, who published, switched on or ran the workflow by hand.

## Read a run

Press a run in the **History** tab to go through it step by step in the **Run** tab. Press a step's row to open it. Each step shows what went into it beside what it gave out, and whether it worked.

![A run, with one step opened to show its input beside its output](/images/guide/workflows-run.png)

## When a run fails

Find the step that failed, marked in the **Run** tab: press it, and its input is on one side and what went wrong on the other. Pressing a step in the list also selects it on the canvas above. Put the step right, then run again.

A step can be set to carry on when it fails, passing on what went wrong, or to take an error path: see [Steps](/guide/workflows/steps).

A step that took its error path is marked in amber, in the **Run** tab and on the canvas, saying **Took its error path** and why. The steps on its usual way show as skipped. The run itself says **Succeeded** unless a step on the path failed too. It isn't sent to you as a failed run is, unless the step is set to: see [Be told when the path is taken](/guide/workflows/steps).

## Try a failed run again

**Where to find it:** Menu > **Workflows** > open a workflow > **Runs**, in the bar along the top > the **History** tab > press a failed run. The two buttons are at the top of the **Run** tab. Only people who can edit the workflow see them.

Each starts a new run with the same trigger data, and asks first, naming the steps it will touch. The failed run stays as it was. The new run says which run it came from, and the failed run lists what came of it.

- **Retry from the failed step** keeps what the finished steps gave out and starts at the step that failed. Finished steps don't run again, so **a message already sent is not sent again**. The steps after the failed one run for the first time.
- **Run again from the start** runs every step again. **Anything a step sends or changes, it sends or changes again, for real.** Use it when you want the whole thing done over.

The failed step itself does run again. If it tried to send something before it failed, the box says so: that may go out a second time, unless the service can tell it's the same try. For the same reason a service that keeps its answer to a try, such as a payment service, may give the same refusal for a day. **Run again from the start** counts as a new send.

Both run the version the failed run ran on, even if you have published since. To try your changes instead, press **Run**.

A button is greyed out, with the reason under it, when:

- the run is being tried again already;
- a try of it already worked, so retrying would do those steps a second time (**Run again from the start** is still there);
- a step of it is still finishing;
- no step failed, such as a run that began too many steps, so there is nowhere to retry from;
- a step that would run can't any more: this version of it is no longer run by the app, or a connection or table it uses has gone.

A message or webhook that started the run is not taken as new, and nothing has to be sent again. A reply token from LINE can be used only once and soon after the message, so a LINE reply step goes down its "not sent" way if it has one, and otherwise fails saying so. A run that a **For each** started is tried on its own, and doesn't change what that step gave out. A **For each** that hadn't finished is not kept, so a retry starts all its items again. A run tried again goes on beside any newer run for the same chat.

## Runs that wait

A run on a **Delay** or waiting for an approval stays in the list until it is done. A step asking for approval shows in the **Run** tab with **Approve** and **Reject** buttons and a box for a note, for those who can edit the workflow. **Stop**, at the right of the panel's top row, ends a run that is still going. Publishing again does not change it: a run always finishes as the version it started with.
