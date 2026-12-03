import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// In a component's scoped styles, `:global(.dark) .thing` is made just
// `.dark`: Vue leaves out all that follows `:global()`, so what was meant for
// one thing colours everything dark. The whole selector goes inside it:
// `:global(.dark .thing)`.

const vueFiles = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((each) => {
        const path = join(folder, each.name);

        return each.isDirectory()
            ? vueFiles(path)
            : each.name.endsWith('.vue')
              ? [path]
              : [];
    });

describe('scoped styles', () => {
    it('have nothing after :global(), where it would be lost', () => {
        const lost = vueFiles('resources/js').flatMap((path) =>
            readFileSync(path, 'utf8')
                .split('\n')
                .filter((line) => /:global\([^)]*\)\s+[^{,\s]/.test(line))
                .map((line) => `${path}: ${line.trim()}`),
        );

        expect(lost).toEqual([]);
    });
});
