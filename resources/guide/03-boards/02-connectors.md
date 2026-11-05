# Connectors

**Where to find it:** Menu > Boards > open a board > the connector button in the bar along the foot of the board (to the right of **Shapes**) to draw one, then select the line > panel on the right to change it.

A connector is a line from one thing to another. Pick the connector (**A**) and drag from one shape to the next. Its ends stay joined to both shapes: move either, resize it, and the line follows.

## Its kind

Click a connector to select it. In the panel on the right, **Type** is the first button; click it for the list of kinds. Each kind sets both ends and the dash together:

| Kind                       | For                                 |
| -------------------------- | ----------------------------------- |
| Arrow, Line, Both ways     | Ordinary diagrams                   |
| Dashed arrow               | Something that happens now and then |
| Uses, Depends on           | Software: one part needs another    |
| Is a kind of, Implements   | Classes: inheritance and interfaces |
| Has, Is made of            | Classes: one holds another          |
| One to one, One to many, … | Data models, in crow's-foot         |

Each end can also be set on its own. In the same panel, open **Ends** (it starts folded) and pick for the start and the end: none, an arrow, an open arrow, a hollow arrow, a circle, a ring, a diamond, a bar, or the crow's-foot ends (one and only one, many, one or many, zero or one, zero or many).

## How it runs

In the panel on the right, **Routing** is a row of three small buttons that choose the way between its ends: in right angles, straight, or curved. Point at one to see its name. **Line** is a row of three more: solid, dashed or dotted, and **Thickness** is the slider under it.

**Start on** and **End on**, lower down, say which side of the shape each end sits on. **Auto** keeps each end facing whatever is at the other; choose a side to keep it there.

Where two connectors cross, one hops over the other, so it is clear which goes where.

## Words on a line

Double-click the line itself to write on it, such as "yes" and "no" out of a decision.

:::callout 💡
A connector can join one row of a table or class to another, such as a foreign key to the column it points at. See Diagrams.
:::
