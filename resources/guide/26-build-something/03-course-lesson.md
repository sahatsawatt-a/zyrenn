# Build a course lesson

You'll write a lesson as a note, with maths, a graph, and practice questions. The app's own course notes are built like this.

## The shape of a good lesson

1. **A goal**, in a callout at the top, saying what the reader will be able to do.
2. **Sections under headings**, in the order they build on each other.
3. **Worked examples** in the flow of the text.
4. **Tips and common mistakes**, also in the text.
5. **Practice at the end**, testing only what the lesson taught.

Keep callouts rare. A page of boxes reads as a pile of asides, so use one for the goal and let the rest flow.

## See one

This is what those pieces look like. These are live, so try them.

:::callout 🎯 blue
**Goal:** read a straight line's slope and where it crosses, from its equation.
:::

A straight line is written $y = mx + c$. Here $m$ is its slope, how steep it is, and $c$ is where it crosses the $y$ axis. Drag the sliders and watch the line change:

```plot
x = -5 to 5
m = 1 from -3 to 3
c = 0 from -5 to 5
y(x) = m * x + c
title: A straight line
x: x
y: y, -10 to 10
```

**Worked example.** For $y = 2x + 1$, when $x = 3$:

$$
y = 2 \times 3 + 1 = 7
$$

**Try one.** What is $y$ for $y = 3x - 2$ when $x = 4$?

:::reveal Show the answer
$y = 3 \times 4 - 2 = 10$
:::

Callouts can use any emoji and background colour. Keep them for things that really matter:

:::callout ⚠️ yellow
A warning stands out in yellow.
:::

:::callout ✅ green
A result to expect suits green.
:::

## Write it

1. Open **Notes** and make a new note.
2. Type **/callout**. Press its emoji to choose another emoji and a background colour, then write the goal.
3. Use headings to divide it. Type `##` then a space.
4. Add maths between dollar signs, like `$y = mx + c$`.

## Show it, don't just say it

Type **/** to add any of these:

| Add                  | Good for                                            |
| -------------------- | --------------------------------------------------- |
| A graph with sliders | Letting readers change a value and see what happens |
| A circuit            | Running what you're explaining                      |
| A board or frame     | A diagram kept up to date                           |
| A reveal             | Hiding an answer until they try                     |
| A video              | A demonstration                                     |

## Add practice

1. Make an exercise. See [Build a maths exercise](/guide/build-something/maths-exercise).
2. Type **/exercise** and pick it.

Only ask about what this lesson or an earlier one has taught, including in the explanations.

## Check it on a phone

Long formulas and wide tables can be cut off on a small screen. Stack the steps of working on separate lines, and use a list rather than a wide table.

## Next

- See [Math](/guide/notes/math) and [Graphs](/guide/notes/graphs).
