// Code to start from in a Run code step, for each language: a few common
// pieces of work, each reading the step's data as formulas do (trigger,
// input, node("key")) and giving back a record. Put in where the cursor is.

export type Snippet = { label: string; code: string };

export const SNIPPETS: Record<'javascript' | 'python', Snippet[]> = {
    javascript: [
        {
            label: 'Count the words in a text',
            code: `const words = String(trigger.text ?? '').trim().split(/\\s+/).filter(Boolean);\n\nreturn { words: words.length, first: words[0] ?? '' };\n`,
        },
        {
            label: 'Add up a list',
            code: `const items = input.items ?? [];\nconst total = items.reduce((sum, item) => sum + Number(item.price ?? 0), 0);\n\nreturn { total, count: items.length };\n`,
        },
        {
            label: 'Keep only some of a list',
            code: `const kept = (input.items ?? []).filter((item) => Number(item.price) > 100);\n\nreturn { kept, count: kept.length };\n`,
        },
        {
            label: 'Days until a date',
            code: `const until = new Date(trigger.date);\nconst days = Math.ceil((until - new Date()) / 86400000);\n\nreturn { days };\n`,
        },
        {
            label: 'Pick some fields',
            code: `const { name, email } = trigger;\n\nreturn { name, email };\n`,
        },
    ],
    python: [
        {
            label: 'Count the words in a text',
            code: `words = str(trigger.get("text", "")).split()\n\nresult = {"words": len(words), "first": words[0] if words else ""}\n`,
        },
        {
            label: 'Add up a list',
            code: `items = input.get("items", [])\ntotal = sum(float(item.get("price", 0)) for item in items)\n\nresult = {"total": total, "count": len(items)}\n`,
        },
        {
            label: 'Keep only some of a list',
            code: `kept = [item for item in input.get("items", []) if float(item.get("price", 0)) > 100]\n\nresult = {"kept": kept, "count": len(kept)}\n`,
        },
        {
            label: 'Days until a date',
            code: `from datetime import date\n\nuntil = date.fromisoformat(trigger["date"][:10])\nresult = {"days": (until - date.today()).days}\n`,
        },
        {
            label: 'Pick some fields',
            code: `result = {"name": trigger.get("name"), "email": trigger.get("email")}\n`,
        },
    ],
};
