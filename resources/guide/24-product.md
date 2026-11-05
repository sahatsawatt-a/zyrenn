# Product

**Where to find it:** Top-left switcher > choose a project > Menu > **Product**. It has four tabs: **Tree**, **Requests**, **Requirements** and **Coverage**.

Product tracks what a project is making, from what someone asked for through to what's live. It's for making sure nothing gets lost along the way, and it belongs to a project.

<video src="/images/guide/tour-product.webm" title="Show me: Open the Product page"></video>

![A project's Product page on its Tree tab: components, and what each lets someone do with how it stands](/images/guide/product-tree.png)

## In short

- **The tree:** the parts of the product, and what each can do.
- **Requests:** what people asked for, kept word for word.
- **Requirements:** what the product must do, checked by criteria.
- **Gaps in the trail:** where something asked for isn't built, tested or live.

## See the trail

Here's one piece of work followed from start to finish:

```mermaid
flowchart LR
    A["Request: Let me export to PDF"] --> B["Requirement: A note saves as a PDF"]
    B --> C["Ticket: Build the export"]
    C --> D["Capability: Export as PDF, live"]
```

## The tree

A **component** is a part of the product, such as a screen or service. A **capability** is something it lets someone do. Each gets a code that's never reused, such as CMP-4 or CAP-12.

Press **New part**, then choose its **Kind** and what it goes **Under**. A capability has a status, showing **How far it has got**, from planned through building to live.

Open a part to see what it does, its history, and what uses it. Before you change a shared part, check what a change would reach: the parts that depend on it, with their requirements and open tickets.

## Requests

A request keeps **What was asked, as it was asked**, with **Who asked**. It's never reworded, so you can always go back to the original. Requests can be typed in, or kept from a [chat](/guide/inbox) or a [ticket](/guide/projects/tickets). **Open the chat** returns to where it came from.

## Requirements

**Requirements made from it** turn a request into **What the product must do**, with acceptance criteria. A requirement counts as **Verified** only once every criterion is met. An agent can draft requirements for you to check and keep.

## Work and gaps

Link tickets to parts as their **Work**. **Gaps in the trail** then shows, most pressing first:

- live parts with open bugs
- live parts nobody has verified
- requirements with no work
- verified parts that aren't live
- work or live parts with no requirement

Start with the top of that list.

## A simple way to use it

1. Keep every request word for word.
2. Turn the ones you'll do into requirements.
3. Link tickets as the work starts.
4. Mark capabilities live as they ship, and check the gaps each week.
