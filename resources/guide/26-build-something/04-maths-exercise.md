# Build a maths exercise

You'll write a question that gives new numbers on every try, with a worked explanation.

## What you'll build

One question, written once. Each try draws its own numbers:

| Try    | The person sees                                                       | Right answer |
| ------ | --------------------------------------------------------------------- | ------------ |
| First  | A motor turns 3 times a second for 4 seconds. How many turns is that? | 12           |
| Second | A motor turns 7 times a second for 6 seconds. How many turns is that? | 42           |
| Third  | A motor turns 5 times a second for 9 seconds. How many turns is that? | 45           |

## Write the question

![The Edit tab: its title, its intro, its settings and the list of questions](/images/guide/exercises-editor.png)

1. Open **Exercises** and start a new one, with a **Title**.
2. Add a question, with **Its kind** set to **Number**.
3. Add a value named `a`, **From, to** 2 to 9, with a **Step** of 1.
4. Add another named `b` the same way.
5. Write the question:

```
A motor turns {{a}} times a second for {{b}} seconds. How many turns is that?
```

## Work out the answer

Set the answer as a formula: `a * b`. The app works it out for whichever numbers were drawn. Set **Tolerance** if rounded answers are fine.

## Explain it

Write the explanation with the same values, so it shows the working with that person's numbers:

```
Turns = turns a second × seconds = {{a}} × {{b}} = {{= a * b}}.
```

## Try it

![An exercise being done: one question wants a number, the other a choice](/images/guide/exercises-do.png)

1. Press **See how it comes out** a few times, to check the numbers all make sense.
2. Open the **Do it** tab and answer it.
3. Get one wrong on purpose, and read the explanation as a learner would.

## Share it

**Share to do** makes a link. Or type **/exercise** in a note to place it straight after the lesson.

## Next

- See [Values that change](/guide/exercises/values-that-change).
- Add a conditional value, so that a subtraction never goes negative.
