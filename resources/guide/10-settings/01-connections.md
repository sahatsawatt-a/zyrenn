# Connections

**Where to find it:** Menu > your name at the foot > **Settings** > **Connections**. For a project's own: switch to the project at the top of the menu, open the switcher again > **Project settings** > **Connections** > **Manage connections**.

A connection is another service's key, saved once and then chosen in a workflow's step. Add one under **Settings**, then **Connections**, with **Add connection**, at the top right of the list.

| Connection                                       | For                                          | Needs                                             |
| ------------------------------------------------ | -------------------------------------------- | ------------------------------------------------- |
| A model of your own                              | Ollama or LM Studio, on your machine         | Its address; no key                               |
| A hosted model                                   | OpenRouter, OpenAI, Groq or Google Gemini    | Your key                                          |
| Telegram                                         | A bot that hears from and answers people     | The bot's token, from BotFather                   |
| LINE                                             | A channel that hears from and answers people | Its channel access token and secret               |
| LinkedIn, Facebook, Instagram, Threads, WhatsApp | Posting and messages                         | Your app's keys, then signing in with the service |
| SerpApi, Tavily                                  | Searching the web from a workflow            | Your key                                          |

**Test** checks that a connection still works. It is a button on the right of each connection in the list, for the kinds that can be tested. On a narrow screen it is in the menu of three dots beside the connection. The same menu has **Edit** and **Remove**, and **Sign in** for the services that ask you to sign in. A model connection can name its **usual model**, the one steps start with: press **Edit** on the connection, and choose it in the form.

## Webhooks

A Telegram bot is pointed at the app for you when a workflow using it is switched on. To see how it stands, open the bot's **⋯** menu and choose **Webhook**: Telegram says where the bot sends (any secret in the address hidden), whether that is this app, how many messages are waiting, and its last error and when. A LINE channel shows its webhook address under its row in the list, to paste in the LINE Developers console under Messaging API.

## Yours, or a project's

The connections under your **Settings** are yours alone. A project keeps its own under **Project settings** (in the switcher at the top of the menu, once you are in the project), so nobody's own key pays for shared work; its owners and editors manage them. Press **Manage connections** in the **Connections** section of that page.

Removing a connection stops the workflows that use it until they are given another.
