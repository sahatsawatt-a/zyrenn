# AI clients over MCP

**Where to find it:** Menu > your name at the foot > **Settings** > **MCP**.

Claude, Cursor, VS Code, Gemini, Codex, Windsurf, Zed, Cline and other AI clients can read and change your notes, boards, tables, trips, places, Drive, workflows and tickets, through MCP.

![MCP settings, with what to paste into a client](/images/guide/settings-mcp.png)

## Connect a client

1. Under **Settings**, then **MCP**, type a name in **Token name** at the top, such as "Claude Code on laptop", and press **Create token**. The button beside it says what the token may do, and opens a choice of what to allow: see Limit what a token may do, below.
2. Copy it straight away, with the **Copy** button in the green box that appears under the name: it is not shown again.
3. Further down, under **Connect a client**, choose **HTTP** (from any device that reaches the app) or **stdio** (on this machine), then your client. What to paste or run is shown, with your new token in it.

**Active tokens**, at the foot of the page, lists each token with when it was last used. Press **Revoke**, at the right of a token, to cut off the client using it.

## Limit what a token may do

By default a new token may do everything you can do through MCP. You can give a token less. Use this when a client only needs part of your work, or should only look and not change: a token for a client that summarises your notes can be limited to reading **Notes**, so a slip cannot touch your tables or Drive.

**Before you create it.** On the **MCP** page, the button beside **Create token** (the one with the sliders icon) shows what the new token will be allowed. It starts as **Everything**. Press it and a list opens under the row. Each part of the app has its own row, with three choices, **Off**, **Read** and **Change**:

- **Off**: the client cannot use that part at all.
- **Read**: it can look at it, but not change it.
- **Change**: it can look and change.

The parts are Notes, Boards, Tables, Trips, Designs, Graphics (Media), Songs (Music), Exercises, Saved places, Drive, Workflows, Browser checks, Projects, Tickets, Product, Chats with customers, Planner (posts), Knowledge, Agents, Connections and The guide. The line **All:** above the list, with **Off**, **Read** and **Change**, sets every part at once. Start from **All: Read**, say, and then turn single parts to **Change**. **Show tools**, at the right of that line, lists under each part the tools a client would get with your choice (**Hide tools** closes it). Then press **Create token**. The button's words follow your choices: **Read only, everything**, **Nothing**, or a line such as "Change: Notes · Read: Tables".

**For a token you already have.** In **Active tokens**, at the foot of the page, each token shows a line under its name saying what it may do. Press **Access**, to the left of **Revoke**, and a box titled with the token's name, such as "What “Notes helper” may do", opens, with the same list. Change the choices and press **Save**. The token itself stays the same; a client using it sees only the allowed tools, from its next call. Press **Cancel** to leave it as it was.

For example, you create a token named "Notes helper", press the button beside **Create token**, press **All: Off**, then set **Notes** to **Change** and press **Create token**. The client you give it to can read and edit your notes, and cannot reach your Drive or anything else. If you later want it to read your **Tables** too, press **Access** on "Notes helper" and set **Tables** to **Read**.

## What to ask

Ask in your own words; the client finds pages by their names:

- "Add 'rain jacket' to my Packing list note."
- "Draw our sign-up flow on a board called Sign-up, as a flowchart."
- "Make a table of these ten clients, with a Location column."
- "Plan two days in Kyoto as a trip, with the temples on day one."
- "Put this picture in my Drive and show it in the Weekly review note."
- "Go through the open tickets in the Website project, and mark each done as you fix it."

It reads a long note or a big board a part at a time, and changes only what it needs, so it is quick even on large pages.

## In a project

Name the project in what you ask, and the client works there, as you, with your role: a viewer's client can read but not change anything.

:::callout ⚠️
A token acts as you. Keep it like a password, and revoke one you no longer use.
:::
