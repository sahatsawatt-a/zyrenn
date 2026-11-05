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

## Test data

**Test data**, in a panel beside a step's settings, shows what that step was given and gave out the last time it ran, as a card for each step with its parts marked by kind. Click a part to put it into the setting you are writing, so nothing has to be typed by hand. If you cannot see the panel, press the small braces button (**Show the test data**) at the top of the step's panel; the **X** in the **Test data** panel hides it again. On a phone, the step's panel has two tabs at the top, **Settings** and **Test data**.

Run the workflow once with **Run**, in the bar along the top, to have test data to work from. The menu at the top of the **Test data** panel picks which run to look at.
