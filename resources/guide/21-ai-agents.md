# AI agents

**Where to find it:** Menu > **Agents**.

An agent is a model with instructions, knowledge and tools: a named helper you set up once and use across chats, the Inbox and workflows. Every change is kept, so you can go back.

<video src="/images/guide/tour-ai-agents.webm" title="Show me: Find your agents"></video>

![The Agents page, with New agent at the top](/images/guide/ai-agents.png)

## In short

- Choose a **Model**, and write its **Instructions**.
- Give it **Knowledge it answers from**, and tools if it needs them.
- Use **Try it** before relying on it.
- Each saved change is a version you can return to.

An agent needs an AI connection first. See [Connections](/guide/settings/connections).

## Make an agent

1. Open **Agents** and press **New agent**.
2. Give it a **Name** and an **AI connection**, then pick its **Model**.
3. Write its **Instructions**. Say what it's for, how it should sound, and what to do when it doesn't know.
4. Under **Knowledge it answers from**, choose what it can read. See [Knowledge](/guide/knowledge).
5. Under **Try it**, type **What a customer might write** and press **Ask it**.

## Write good instructions

- Say who it is and who it's talking to.
- List what it should and shouldn't do.
- Tell it to say when it doesn't know, rather than guess.
- Give one or two examples of a good answer.

Then try it on real questions, including awkward ones, and adjust.

## Check its answers

An answer shows what it came from, so you can check it before sending. This matters most for prices, dates and policies. Models can state wrong things confidently.

## Versions

Each change keeps a version, with **What changed**. If a new version answers worse, go back to an earlier one.

## When its model goes away

A host sometimes stops offering a model, as OpenRouter does with free ones. Asking an agent for it then fails.

Zyrenn looks every hour. When a model you chose is no longer offered, you hear once, in a chat of your own called **AI model alerts**. It names what asked for it and where to change it, and where the model was free, some free ones the host has now. In a project, the one who made the thing hears, or a project owner once they have left.

It looks at agents, knowledge bases, chats with AI, **Ask AI** steps in workflows that are on, and each connection's usual model. The agent's card also says so, and so does the model choice wherever you pick one.

## Tools

An agent can use the app's own tools, or another MCP server's, to look things up and act. Only give it the tools it needs, especially any that send messages or change data.

## Where agents work

- In [Chat](/guide/chat), as someone to talk to
- In the [Inbox](/guide/inbox), drafting replies
- In a [workflow](/guide/workflows), as a step
