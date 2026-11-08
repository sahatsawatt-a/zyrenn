# Values that change

**Where to find it:** Menu > **Exercises** > open one > the **Edit** tab > a question.

A question can draw new numbers or names each try, so someone can't simply remember the answer. The answer is worked out by a formula, and each try keeps its own values, so a person sees the same numbers until they start again.

## Add a value

1. In the question, open its values and add one.
2. Give it a short name, such as `a`.
3. Choose how it's drawn:
    - **From, to** with a **Step:** a number in a range, such as 2 to 12 in steps of 1
    - **One of**, under **What to pick from, by commas:** a word or number from a list

Conditions can keep the draw sensible, for example so that `a` is always bigger than `b`.

## Use it in the words

Write `{{a}}` where the value should appear. For a sum worked out from values, write a formula such as `{{= a * 2}}`.

```
A shop sells {{a}} pens at {{b}} baht each. How much is that in total?
```

## Work out the answer

For a **Number** or **True or false** question, the answer can be a formula instead of a fixed value, such as `a * b`. The explanation can use the same values, so it shows the working with the numbers that person was given.

## Help while you write one

Once a question has values, its formulas get help as you type: the answer of a **Number** question, the formula of a **True or false**, and **Only when**.

- **Values as chips.** The values sit above each formula box. Click one to put its name in where the cursor is. As you type, names and maths functions are offered, and **Tab** takes the first.
- **A slip pointed out.** A name that isn't one of the values (`Rr` for `R`) is underlined, with "did you mean **R**?". One click puts it right.
- **What it comes to.** Under the box, the formula is worked out on one draw of the values, for example "With R = 8, a = 10: 1.25". **Other values** draws again. The answer is only worked out on values that **Only when** lets through. **Only when** itself shows a draw it lets through, or says when none can pass.
- **In the question's words.** Each value is a chip under the question: a click puts `{{a}}` in where the cursor is, and `{{= …}}` starts a worked-out one. A name inside `{{ }}` that isn't a value is pointed out, with a click to put it right.
- **Make blank.** In a **Fill in the blanks** question, pick out some words and press **Make blank**: they become `[[words]]`, with those words as the blank's answer.

The text stays yours to write. Enter doesn't break a formula's line, and nothing here changes how a question is kept.

**Only when**, and the formula of a **True or false**, can also be built in plain words: a row of a value, how it's tested (**is more than**, **is not**, **contains** …) and what against, with **And another test** and **all / any**. The formula the rows make is written in the box under them. **Just the formula** folds the rows away.

## Check it before sharing

- In the editor, a value shows by its name, marked so it stands out.
- **See how it comes out** shows the question with real numbers drawn in. Press it a few times to check that different numbers still make sense.
- The draft warning tells you if you've used a value that doesn't exist.

Maths functions such as square root, sine and logarithm are available in formulas.
