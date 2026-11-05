# Code

**Where to find it:** Menu > Notes > open a note > type / and pick Code Block.

**/code** gives a block for code, coloured by its language. Choose the language from the list at the top left of the block; **Copy**, at the top right of the block, copies the whole block.

```python
def total(rows):
    return sum(row["cost"] for row in rows)
```

In Markdown, a code block goes between lines of three backticks, with its language after the first:

````markdown
```sql
SELECT name FROM customers WHERE city = 'Kyoto';
```
````

A short piece of code in a sentence goes between single backticks: `npm run dev`.

:::callout 💡
Some languages are drawn instead of shown: `mermaid` for diagrams, `circuit` for schematics, `plot` for graphs and `timing` for signals. Each has a page of its own here.
:::
