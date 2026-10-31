// Lets Node run the app's own TypeScript as it is written -- the code the
// browser runs, with nothing built in between. Node takes the types off by
// itself; what it will not do is find "@/features/…" or a file named without
// its ending, read a .json file imported like any other, or gather files as
// Vite's import.meta.glob does (each part's record, resources/parts). This
// does: a glob of eager files is read as it loads, its contents written in.
//
//     node --import ./collab/ts-loader.mjs some-script.mjs
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, relative, resolve as pathOf } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const source = pathOf(
    dirname(fileURLToPath(import.meta.url)),
    '../resources/js',
);
const ENDINGS = ['', '.ts', '.mjs', '.js', '.json', '/index.ts'];

const fileFor = (path) =>
    ENDINGS.map((ending) => path + ending).find(
        (each) => existsSync(each) && statSync(each).isFile(),
    );

/**
 * The module's import.meta.glob calls -- eager, each file's default or its
 * text ("?raw") -- written as the files they find, by the path the module
 * names them by.
 */
const globbed = (code, file) =>
    code.replace(
        /import\.meta\.glob\s*(?:<[^>]*>)?\s*\(\s*'([^']+)'\s*,\s*\{([^}]*)\}\s*,?\s*\)/g,
        (whole, pattern, options) => {
            if (!/eager:\s*true/.test(options)) {
                return whole;
            }

            const here = dirname(file);
            const raw = /'\?raw'/.test(options);
            const found = globSync(pathOf(here, pattern)).sort();

            return `({${found
                .map((each) => {
                    const named = relative(here, each).replace(/\\/g, '/');
                    const text = readFileSync(each, 'utf8');

                    return `${JSON.stringify(named.startsWith('.') ? named : `./${named}`)}: ${raw || !each.endsWith('.json') ? JSON.stringify(text) : text}`;
                })
                .join(',\n')}})`;
        },
    );

registerHooks({
    resolve(specifier, context, next) {
        const from = context.parentURL?.startsWith('file:')
            ? dirname(fileURLToPath(context.parentURL))
            : null;
        const path = specifier.startsWith('@/')
            ? pathOf(source, specifier.slice(2))
            : specifier.startsWith('.') && from
              ? pathOf(from, specifier)
              : null;
        const file = path && fileFor(path);

        return file
            ? { url: pathToFileURL(file).href, shortCircuit: true }
            : next(specifier, context);
    },
    load(url, context, next) {
        if (url.endsWith('.json')) {
            return {
                format: 'module',
                source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`,
                shortCircuit: true,
            };
        }

        const loaded = next(url, context);

        if (url.endsWith('.ts') && loaded.source) {
            const code =
                typeof loaded.source === 'string'
                    ? loaded.source
                    : new TextDecoder().decode(loaded.source);

            if (code.includes('import.meta.glob')) {
                return { ...loaded, source: globbed(code, fileURLToPath(url)) };
            }
        }

        return loaded;
    },
});
