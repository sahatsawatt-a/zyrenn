# Workflows

**Where to find it:** Menu > **Workflows**, in your own space or in a project (switch to the project at the top of the menu first). The list shows your workflows and folders; press a workflow's name to open it.

A workflow is a row of steps that runs on its own. The first step says **when** it starts; each step after it does one thing with what came before.

<video src="/images/guide/tour-workflow.webm" title="Show me: Start a workflow"></video>

## Make one

1. In the **Workflows** list, press **New workflow**, at the top right, or **From a template**, beside it, for one already joined up. Viewers of a project do not see these buttons. A new workflow opens as a canvas: the steps are boxes on it, the bar along the top has its name and its buttons, and a step's panel opens on the right when you press the step.
2. Choose what starts it: by hand, on a schedule, a chat message, a webhook, another workflow, or a message on Telegram, LINE, WhatsApp, Instagram or Threads. A new workflow begins with **Run by hand**. To change it, press **Add step** at the top left of the canvas (or use the step list already open on the left), and look under **Start a run** or type in **Find a step**.
3. Add the next step from the **+** at the end of a step on the canvas. The step list opens on the left, with **Find a step** at its top. A step can read what the steps before it gave out.
4. Press **Run**, in the bar along the top, to try it. The run opens in a panel along the foot of the page, step by step, each with what went in beside what came out.
5. Press **Publish**, at the right of the bar along the top, then turn on the **Off** / **On** switch beside it, and it runs by itself from then on.

![A workflow of four steps: run by hand, an If, and a step down each of its two ways](/images/guide/workflows-steps.png)

## Start from a template

**From a template**, at the top of the **Workflows** list, gives you a workflow already joined up, ready for your connections. Pick one in the box that opens (**Find a template** searches it):

- AI answers on Telegram, or on LINE
- Telegram or LINE chats kept in a chat room here, both ways
- Files sent on Telegram or LINE, kept in the Drive
- A daily summary sent to Telegram
- A rich menu for a LINE channel

| To learn about                          | Read                                                  |
| --------------------------------------- | ----------------------------------------------------- |
| Schedules, messages and webhooks        | [What starts a workflow](/guide/workflows/starts)     |
| Every kind of step                      | [Steps](/guide/workflows/steps)                       |
| `{{ trigger.text }}` and test data      | [Using what came before](/guide/workflows/using-data) |
| Reading a run, and when one fails       | [Runs](/guide/workflows/runs)                         |
| Drafts, versions and switching on       | [Publish and switch on](/guide/workflows/publish)     |
| Files from messages, and into the Drive | [Files in a workflow](/guide/workflows/files)         |
| JavaScript in a step                    | [Run code](/guide/workflows/run-code)                 |

:::callout 💡
A step that talks to an outside service, such as a Telegram bot or an AI model, needs a **connection**: that service's key, saved once under Menu > your name at the foot > **Settings** > **Connections**.
:::
