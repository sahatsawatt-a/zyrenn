# Chat rooms

**Where to find it:** Menu > **Chat**, in your own space (**Personal** at the top of the menu). Your rooms are listed under **Chat rooms**; press one to open it.

A chat room of your own is a place that you and your workflows write in. Press **New Chat Room**, at the top right of **Chat**, and give it a title. The title is the name at the top of the room: click it to change it.

## Write in it

**Enter** sends; **Shift + Enter** starts a new line. Write in the box at the foot of the room. A file can be pasted or dropped in the box, or attached with the paperclip beside it, which offers **From this device**, **From the Drive** and **A place**. The emoji button beside it adds an emoji, and the send button, at the right, sends. Pictures and videos show in the chat; other files as a link.

## An AI that answers

A model answers in a room through a workflow, which you make under Menu > **Workflows**:

1. A **Chat message** start, set to this room. Choose the room in the step's panel, on the right of the workflow.
2. **Ask AI**, with your model's connection, asking it `{{ trigger.text }}`. The connection is one you saved under Menu > your name at the foot > **Settings** > **Connections**.
3. **Write in a room**, writing the answer back.

The templates **AI answers on Telegram** and **AI answers on LINE** are the same, for a bot or a channel. Find them with **From a template**, at the top of **Workflows**.

## An agent in the room

Where the app's admins have switched agents on, a room of your own can have an **agent** of its own: a model that answers each message you write there, without a workflow. You can tell it is on by the heading of **Chat**: it says **Personal AI Chats** in place of **Chat rooms**, and the list's text speaks of AI chats. Inside a room there is then a button in the bar along the top, **Set up agent**, which changes to **Agent** once a model is chosen. (On a narrow screen only its icon shows.) Where agents are off, you see neither, and a model answers only through a workflow, as above.

Use an agent when you just want to ask a model things, and keep the conversation, without building anything. Use a workflow when the answer has to go somewhere else, such as to Telegram.

To set one up:

1. Open the room and press **Set up agent**. A box called **Agent** opens.
2. Under **Connection**, choose one of your model connections. If you have none, the box says "You have none yet" with a link, **Add one in settings**: it leads to Menu > your name at the foot > **Settings** > **Connections**. The first choice, **None: only keep what I write**, makes the room a plain log.
3. Under **Model**, which shows once a connection is chosen, pick a model, or leave it empty for the connection's usual model. Some lists have a switch to show only free models.
4. Under **Instructions**, write how it should answer, if you like. Then press **Save**.

Until a room has both a connection and a model, a note at the top of the room says "No agent answers here, so this is only a log of what you write", with a link, **Choose a connection and model**, that opens the same box.

Once it is set up, each message you send is answered by the model. The answer shows as it is written, with "Thinking…" before the first words, and the send button turns into a stop button while it writes: press it to cut the answer short. The model is shown your instructions and the latest 40 messages of the room, so it can follow the conversation. If the model cannot answer, the room shows the reason in red under the messages.

For example, in a room called "Thai practice" you choose your OpenRouter connection, leave the model empty, and write as instructions: "Answer in simple Thai, then give the English in brackets." Each thing you write there then gets an answer in that style.

Only your own rooms can have an agent, not direct messages or project groups. An agent answers with your connection and key, so the model's costs, if any, are yours.

## A chat from outside, kept here

A room can hold a Telegram or LINE chat, both ways: what people send there shows here, and what you write here goes to them. The templates **Telegram chats in a room, both ways** and **LINE chats in a room, both ways** set it up (**From a template**, at the top of **Workflows**). **About this chat** then shows who it is with, the service, and notes of your own about them. Open it with the **i** button in the bar along the top of the room.
