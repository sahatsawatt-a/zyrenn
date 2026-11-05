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

## Check it before sharing

- In the editor, a value shows by its name, marked so it stands out.
- **See how it comes out** shows the question with real numbers drawn in. Press it a few times to check that different numbers still make sense.
- The draft warning tells you if you've used a value that doesn't exist.

Maths functions such as square root, sine and logarithm are available in formulas.
