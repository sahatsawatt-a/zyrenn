# Run code

**Where to find it:** Menu > **Workflows** > open a workflow > the step list on the left > **Data** > **Run code**. Its code box and **Stop it after, in seconds** are in the step's panel on the right.

**Run code** runs code you write, in JavaScript or in Python, on what came before, and gives out what it returns. It is for working something out that a formula cannot say easily.

```javascript
// trigger, input and node("key") are what formulas read.
const words = String(trigger.text ?? '')
    .trim()
    .split(/\s+/);

return {
    words: words.length,
    first: words[0] ?? '',
};
```

- In JavaScript, write the body of a function. A record it returns is given out as it is; anything else is given out as `value`.
- `console.log` writes in the run's log.
- It can only work things out: it reaches no network and no files.
- **Stop it after, in seconds** ends it if it runs too long: at most 30, unless the app's admins have allowed more.

## Writing the code

The code box is a code editor: lines numbered, the language coloured, brackets closed as they are opened, Tab to indent, Ctrl+F to find. As you type a name such as `trigger.or`, it offers the names the step's test data has, written as the language reads them: `trigger.order.total` in JavaScript, `trigger["order"]["total"]` in Python. Run the workflow once, or press **Run this step**, for there to be test data; Ctrl+Space offers them without typing.

**Start from…**, above the box on the right, puts a piece of code in where the cursor is, in the step's language: counting the words in a text, adding up a list, keeping only some of a list, the days until a date, picking some fields. Change it to fit what came before.

## Language

**Language** is the first setting in the step's panel on the right, above the code box. It offers **JavaScript**, which a step starts with, and **Python**. Use Python when the work is easier to say that way, or when you want a Python package.

In Python, the step gives out what a variable called `result` holds, or, if there is none, the value of the last line. A record is given out as it is; anything else as `value`. `print` writes in the run's log, as `console.log` does in JavaScript. Data from the steps before is read the same way: `trigger`, `input` and `node("key")`.

```python
# trigger, input and node("key") are what formulas read.
result = {
    "text": str(trigger.get("text", "")).strip(),
}
```

If you change the language while the code is still as the step started, the box fills with the starting code of the new language. Code you have written yourself is left alone.

Python is only there where the app's admins allow it. If they have switched it off, a step set to Python stops with "Python is switched off by the app's admins." Switch the step back to JavaScript, or ask an admin.

## Libraries

**Libraries**, below the code box in the same panel, are extra packages your code may use. They are a row of small buttons, one for each library the app's admins have added for the step's language. Press one to turn it on for this step: it shows a tick. Press it again to turn it off. Only libraries that are on can be used by the code: `require("lodash")` in JavaScript, `import numpy` in Python.

You choose from the row; you cannot type in a new one. If the row says "None added for this language yet", an admin has to add some. Admins see an **Add some** link there, which opens the **Workflow settings** page, in the admin part of the menu. It takes the package's name (npm names for JavaScript, PyPI names for Python, such as `numpy`) and, if wanted, a version, and also holds the switch that allows Python and the most seconds a step may run.

Each language has its own libraries. Changing a step's language clears the libraries you had turned on. A library that an admin later takes away shows in the row crossed out, and a step that still uses it stops, saying which library is gone. Press it to take it off the step.

For example, a step set to **JavaScript** with **lodash** turned on can start with `const _ = require("lodash");` and then use `_.sortBy(trigger.items, "price")` to put a list in order.

To call a service, use **HTTP request**; to keep a file, **Save to Drive**.
