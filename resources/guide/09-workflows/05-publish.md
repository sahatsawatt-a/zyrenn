# Publish and switch on

**Where to find it:** Menu > **Workflows** > open a workflow > the bar along the top: **Publish** is at its right end, and the **Off** / **On** switch is just before **Run** and **Publish**. Only people who can edit the workflow see them.

A workflow is made as a **draft**. The editor keeps it as you go, every move and every change, but the draft never runs by itself.

1. **Publish** freezes the draft as a numbered version. Until then the bar along the top says **Not published**, and afterwards a small label such as **v2 · published**, or **v2 · changed since** when the draft has moved on.
2. **Switch it on**, with the **Off** / **On** switch beside Publish (it only shows on a workflow whose first step starts on its own, such as a schedule or a message, and stays grey until a version is published), and its first step starts runs by itself: on its schedule, when a message comes, when its webhook is called.

Change the workflow afterwards and the change stays in the draft until it is published again; what is switched on is always what was published.

Runs already going keep the version they started with, so publishing never changes a run under way.

:::callout ⚠️
Steps that send messages, post, or change tables do so for real when they run, even from **Run**. Try a new workflow on a test chat or a test table first.
:::

## Two people at once

If someone else changes a workflow you have open, it says so: keep yours, or take theirs.

## Going back to an earlier version

**Versions**, at the top of the editor, lists everything published, with when, who and how many steps. Each publish is kept as it was.

- **Run this one** makes that version the one that runs, at once. Your draft isn't touched, and shows as changed. It's refused if something the version used has gone, such as a connection, and says what.
- **Copy to draft** puts that version's steps in the draft, to change and publish again. If the draft has changes that were never published, it asks first, because those would be lost.

Runs already under way finish on the version they started with.
