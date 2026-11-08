# Math

**Where to find it:** Menu > Notes > open a note > type / and pick Inline Math or Equation.

Formulas are written in LaTeX and drawn with KaTeX, either inside a line of text or as an equation of their own.

## In a line

Type **/inline math**, or write the formula between single dollar signs: `$E = mc^2$` gives $E = mc^2$, in the middle of a sentence.

A dollar sign followed by a digit stays text, so "$5 and $10" is not taken for a formula.

## An equation of its own

Type **/equation**, or put the formula on lines of its own between `$$`:

```markdown
$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$
```

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

Click an equation, or a formula in a line, and a small editor opens under it with the LaTeX and a **Syntax** link to every symbol KaTeX knows. The formula is drawn again as you type.

**Symbols**, beside **Syntax**, opens a palette: shapes (a fraction, roots, a power and an index, a sum, an integral, a limit, brackets, a vector), Greek letters and signs (±, ×, ≤, ≥, ≠, ≈, ∞ and more). A click puts one in where the cursor is. A shape leaves the cursor in its first box to fill. Anything you had selected goes in that box, so selecting `a + b` and pressing the fraction gives `\frac{a + b}{}`, with the cursor in the bottom. The palette stays open or folded as you left it, on this device.

## What can be written

Anything KaTeX knows. Some that come up often:

| Write                                          | To get                                         |
| ---------------------------------------------- | ---------------------------------------------- |
| `x^2`, `x_i`                                   | $x^2$, $x_i$                                   |
| `\frac{a}{b}`                                  | $\frac{a}{b}$                                  |
| `\sqrt{x}`, `\sqrt[3]{x}`                      | $\sqrt{x}$, $\sqrt[3]{x}$                      |
| `\sum_{i=1}^{n} i`                             | $\sum_{i=1}^{n} i$                             |
| `\alpha, \beta, \pi, \Omega`                   | $\alpha, \beta, \pi, \Omega$                   |
| `\le, \ge, \ne, \approx`                       | $\le, \ge, \ne, \approx$                       |
| `\vec{F} = m\vec{a}`                           | $\vec{F} = m\vec{a}$                           |
| `\begin{pmatrix} a & b \\ c & d \end{pmatrix}` | $\begin{pmatrix} a & b \\ c & d \end{pmatrix}$ |

Several lines lined up on their `=` go in an `aligned` block:

$$
\begin{aligned}
V &= I R \\
P &= V I = I^2 R
\end{aligned}
$$

:::callout 💡
A board has formulas too: on a board (Menu > Boards > open a board), the **Formula** tool in the bar along the foot of the board (key **E**) puts one anywhere on the canvas.
:::
