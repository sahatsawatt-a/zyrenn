#!/usr/bin/env node
/**
 * Copies in a codebase, found by jscpd: the workflow step "Code: find copies
 * (jscpd)" (App\Support\Workflow\Steps\CodeSteps).
 *
 * Run by server.mjs as a process of its own for each request, so a large
 * codebase has its own memory ceiling and time limit and leaves nothing
 * behind. It reads one JSON request on stdin -- the files, each a path and
 * its text, and how to look -- writes them into a folder of its own, has
 * jscpd read them, throws the folder away, and prints one JSON answer.
 *
 * jscpd only reads the files as text, token by token; nothing in them is run.
 *
 *   in:  {files: [{path, text}], lines, tokens, mode: strict|mild|weak}
 *   out: {ok: true, files, total, formats, clones: [{format, lines, tokens,
 *         a: {path, start, end}, b: {path, start, end}, fragment}]}
 *        or {ok: false, error}
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

// jscpd's ESM build imports a path Node can't resolve; its CommonJS one works
const { detectClonesAndStatistic } = createRequire(import.meta.url)('jscpd');

/** Lines of one copy's code given back at most: enough to see what it is. */
const FRAGMENT_LINES = 40;
const FRAGMENT_CHARS = 4000;

/** Copies given back at most, the longest first; the totals count them all. */
const MOST_CLONES = 5000;

const MODES = ['strict', 'mild', 'weak'];

/**
 * Text above which jscpd keeps what it has read on disk (its leveldb store)
 * rather than in memory: in memory it needs about 100 MB for each MB of code,
 * on disk about 35 MB, a few times slower. Measured on this app's own code:
 * 18 MB took 1.8 GB in memory, 630 MB on disk.
 */
const IN_MEMORY_BYTES = 3 * 1024 * 1024;

const say = (answer) => process.stdout.write(JSON.stringify(answer));

/** A path kept inside the folder: relative, no "..", no NUL. */
const safe = (path) =>
    typeof path === 'string' &&
    path !== '' &&
    path.length <= 1024 &&
    !path.includes('\0') &&
    !path.startsWith('/') &&
    !/^[A-Za-z]:/.test(path) &&
    !path.split(/[\\/]/).some((part) => part === '..' || part === '');

const whole = (n, fallback, least, most) =>
    Math.max(least, Math.min(most, Math.round(Number(n)) || fallback));

/** One side of a copy, by the path it had in the codebase. */
const side = (dir, duplication) => ({
    path: relative(dir, duplication.sourceId).split(sep).join('/'),
    start: duplication.start.line,
    end: duplication.end.line,
});

/** The figures jscpd keeps, under the names the step gives out. */
const figures = (total) => ({
    lines: total.lines,
    tokens: total.tokens,
    sources: total.sources,
    clones: total.clones,
    duplicatedLines: total.duplicatedLines,
    duplicatedTokens: total.duplicatedTokens,
    percentage: total.percentage,
    percentageTokens: total.percentageTokens,
});

async function main() {
    const parts = [];

    for await (const part of process.stdin) {
        parts.push(part);
    }

    let asked;

    try {
        asked = JSON.parse(Buffer.concat(parts).toString('utf8'));
    } catch {
        return say({ ok: false, error: 'Not JSON.' });
    }

    const files = Array.isArray(asked?.files) ? asked.files : [];

    if (files.length === 0) {
        return say({ ok: false, error: 'There are no files to look at.' });
    }

    const dir = await mkdtemp(join(tmpdir(), 'copies-'));

    try {
        const texts = new Map();
        let bytes = 0;

        for (const file of files) {
            if (!safe(file?.path) || typeof file.text !== 'string') {
                continue;
            }

            const path = join(dir, file.path);
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, file.text);
            texts.set(file.path, file.text);
            bytes += Buffer.byteLength(file.text);
        }

        if (texts.size === 0) {
            return say({
                ok: false,
                error: 'None of the files had a path that can be used.',
            });
        }

        const { clones, statistic } = await detectClonesAndStatistic({
            path: [dir],
            minLines: whole(asked.lines, 5, 2, 1000),
            minTokens: whole(asked.tokens, 50, 10, 10000),
            mode: MODES.includes(asked.mode) ? asked.mode : 'mild',
            // The codebase was already narrowed and capped by the app; jscpd's
            // own limits (1000 lines, 100 kB a file) would leave the biggest
            // files out without saying so
            maxLines: 1_000_000,
            maxSize: '2mb',
            gitignore: false,
            absolute: true,
            silent: true,
            noTips: true,
            reporters: [],
            // Kept inside the folder thrown away after, so nothing stays
            ...(bytes > IN_MEMORY_BYTES
                ? { store: 'leveldb', storePath: join(dir, '.jscpd-store') }
                : {}),
        });

        const found = clones
            .map((clone) => {
                const a = clone.duplicationA;
                const first = side(dir, a);

                return {
                    format: clone.format,
                    lines: a.end.line - a.start.line,
                    tokens: a.end.position - a.start.position,
                    a: first,
                    b: side(dir, clone.duplicationB),
                    // Its whole lines as written (jscpd's own fragment starts
                    // and ends mid-line, where its tokens do)
                    fragment: (texts.get(first.path) ?? '')
                        .split('\n')
                        .slice(
                            first.start - 1,
                            Math.min(
                                first.end,
                                first.start - 1 + FRAGMENT_LINES,
                            ),
                        )
                        .join('\n')
                        .slice(0, FRAGMENT_CHARS),
                };
            })
            .sort((x, y) => y.lines - x.lines || y.tokens - x.tokens);

        say({
            ok: true,
            files: texts.size,
            total: figures(statistic.total),
            formats: Object.fromEntries(
                Object.entries(statistic.formats).map(([format, each]) => [
                    format,
                    figures(each.total),
                ]),
            ),
            clones: found.slice(0, MOST_CLONES),
            cut: found.length > MOST_CLONES,
        });
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

main().catch((error) =>
    say({
        ok: false,
        error: `jscpd could not read it: ${String(error?.message ?? error).slice(0, 300)}`,
    }),
);
