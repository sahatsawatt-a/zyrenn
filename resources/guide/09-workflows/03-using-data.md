# Using what came before

**Where to find it:** Menu > **Workflows** > open a workflow > press a step > its panel on the right. The settings you write in are there, and the **Test data** panel opens beside them.

Each step can read what the steps before it gave out.

## In a setting

Write a value between double braces in a setting in the step's panel, where it should go:

| Write                       | Gives                                          |
| --------------------------- | ---------------------------------------------- |
| `{{ trigger.text }}`        | What the first step was given: here, a message |
| `{{ input.name }}`          | A value from the step just before              |
| `{{ node("lookup").rows }}` | A value from any earlier step, by its key      |

So with the test data `{"customer": "Ada", "total": 120}`, a message step might say `Thanks {{ trigger.customer }}, your order of {{ trigger.total }} is in.`

## In a formula

**If**, **Switch** and **Set data** take formulas, written in their settings in the step's panel, with no braces: `trigger.total > 100`, `len(trigger.files) > 0`, `upper(input.name)`. They are the formulas tables use: see Tables, then Formulas.

## Help while you write one

A formula, and a template with `{{ }}` in it, is written in a box that helps as you go:

- **What it comes to:** under the box, **On the test data:** shows what it gives on the step's test data, worked out as a run would. Nothing runs and nothing is saved. With no test data yet, it says to run the workflow once, or to choose a run in **Test data**.
- **The names, above the box:** `trigger`, `input`, each earlier step such as `node("lookup")`, and `env` when the workflow has values. Click one to put it in where the cursor is.
- **Suggestions as you type:** start a name, such as `trigger.or`, and the parts the test data has are offered, such as `trigger.order.total`. Click one, or press **Tab** for the first. In a template they are offered only inside `{{ }}`.
- **"Did you mean":** a mistyped start, such as `trigeer.total`, or a value the workflow hasn't, such as `env.apii`, is underlined in red, with what it most likely meant. Click it to put it right. The parts after `trigger` aren't questioned, since a trigger can send anything.

The text stays yours to write. Clicking or dragging a part of the test data into the box works as before.

## A test in plain words

An **If**'s condition and each of a **Switch**'s ways can be built without writing a formula. Each test is a row: a name (such as `trigger.order.total`), how it's tested (**is**, **is not**, **is more than**, **is less than**, **is at least**, **is at most**, **contains**, **does not contain**, **starts with**, **is empty**, **is not empty**), and what it's tested against, typed or another name. **And another test** adds a row, and with two or more, **Passes when all / any of these are true** joins them.

The formula the rows make is written in the box under them, with what it comes to on the test data: `trigger.order.total > 100 and trigger.order.name = "Bo"`. Writing in the box changes the rows too. **Just the formula** folds the rows away, and the app remembers that choice on this device. A formula the rows can't say, such as one with sums or brackets, is left as it is, with no rows.

## JSON filled in as rows

A setting that takes JSON, such as **Run by hand**'s **Test data**, a payment's body or a PromptX step's inputs, can be filled in as rows. Each row is a name, what kind of value it is (**Words**, **Number**, **Yes / no**, **Nothing**, **List** or **Group**) and the value. A group holds values of its own and a list holds items, each a step in, and **Add a value** adds one where you are.

The JSON the rows make is written in the box under them, so rows only ever make valid JSON, and writing in the box changes the rows. A name given twice in one group is pointed out, since only the last would be kept. **Just the JSON** folds the rows away, and the app remembers that choice on this device. JSON the rows can't show, such as a list on its own or a `{{ }}` outside quotes, is left as it is, with no rows. A `{{ }}` inside a value's words works as usual.

## Test data

**Test data**, in a panel beside a step's settings, shows what that step was given and gave out the last time it ran, as a card for each step with its parts marked by kind. Click a part to put it into the setting you are writing, so nothing has to be typed by hand. If you cannot see the panel, press the small braces button (**Show the test data**) at the top of the step's panel; the **X** in the **Test data** panel hides it again. On a phone, the step's panel has two tabs at the top, **Settings** and **Test data**.

Run the workflow once with **Run**, in the bar along the top, to have test data to work from. The menu at the top of the **Test data** panel picks which run to look at.
