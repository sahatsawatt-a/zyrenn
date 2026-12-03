<?php

namespace App\Support\Note;

use App\Support\Note\Blocks\ComparesVersions;
use App\Support\Note\Blocks\EditsBlocks;
use App\Support\Note\Blocks\ReadsBlocks;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A note as blocks: each paragraph, heading, list, list item, table and so on
 * carries an id (attrs.id), so one can be read or changed on its own -- over
 * MCP, say -- rather than sending the whole note both ways for one sentence.
 * Which kinds carry one is shared with the editor and the collaboration
 * server, in resources/js/features/notes/lib/note-blocks.json.
 *
 * Ids, not positions: someone else writing above a block, live, doesn't
 * change which block an id names.
 *
 * Here are the kinds and ids (what is kept in step with note-blocks.json)
 * and what every part reads a block by; the rest is in Blocks/: a note read
 * in parts (ReadsBlocks), changed by id (EditsBlocks), and two versions
 * compared (ComparesVersions).
 */
final class NoteBlocks
{
    use ComparesVersions;
    use EditsBlocks;
    use ReadsBlocks;

    /** Kinds that only hold words, left out of kinds(). */
    private const WORDS = ['doc', 'paragraph', 'text', 'hardBreak', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote'];

    /** Kinds of list, and the kind of item each holds. */
    private const LISTS = ['bulletList' => 'listItem', 'orderedList' => 'listItem', 'taskList' => 'taskItem'];

    /** The block attribute that leaves a block out of the PDF (features/notes/nodes/PdfHidden.ts). */
    public const PDF_HIDDEN = 'pdfHidden';

    /**
     * @return array{attribute: string, idLength: int, types: list<string>}
     */
    private static function spec(): array
    {
        static $spec;

        return $spec ??= json_decode(
            (string) file_get_contents(resource_path('js/features/notes/lib/note-blocks.json')),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
    }

    /**
     * The kinds of block the built app now being served was built with
     * (public/build/note-blocks.json, written by the build): null when it
     * serves none -- the dev server -- or a build from before the list.
     *
     * @return list<string>|null
     */
    public static function served(): ?array
    {
        $path = public_path('build/note-blocks.json');

        if (! config('app.serve_built') || ! is_file($path)) {
            return null;
        }

        static $read = [];
        $key = $path.'@'.filemtime($path);

        return $read[$key] ??= array_values(array_map('strval', (array) (json_decode((string) file_get_contents($path), true)['types'] ?? [])));
    }

    /**
     * The kinds of block in what is to be written -- a note, or edits to
     * one -- that this app knows and the built app being served does not.
     * Its editor would drop them the next time the note is opened there:
     * that is how a lesson lost its videos (#65). None while no build is
     * served.
     *
     * @param  array<array-key, mixed>  $nodes
     * @return list<string>
     */
    public static function unserved(array $nodes): array
    {
        $served = self::served();

        if ($served === null) {
            return [];
        }

        $found = [];
        $walk = function (array $node) use (&$walk, &$found): void {
            if (is_string($node['type'] ?? null)) {
                $found[$node['type']] = true;
            }

            foreach ($node as $value) {
                if (is_array($value)) {
                    $walk($value);
                }
            }
        };
        $walk($nodes);

        return array_values(array_diff(array_intersect(array_keys($found), self::spec()['types']), $served));
    }

    /**
     * Refuses to write what the app being served would drop, saying why.
     *
     * @param  array<array-key, mixed>  $nodes
     *
     * @throws ValidationException
     */
    public static function refuseUnserved(array $nodes): void
    {
        $kinds = self::unserved($nodes);

        if ($kinds !== []) {
            throw ValidationException::withMessages(['content' => sprintf(
                'Not written: the note would hold %s, which the app being served was built without -- its editor would drop %s the next time the note is opened. Build the app (npx vp build), then write it again.',
                implode(', ', array_map(fn (string $kind) => "\"{$kind}\"", $kinds)),
                count($kinds) === 1 ? 'it' : 'them',
            )]);
        }
    }

    /**
     * The document with an id on every block that should carry one. A block
     * without one, or with one used before it (a paragraph split in two), gets
     * a new one; the rest keep theirs.
     *
     * @param  array<string, mixed>|null  $doc
     * @return array<string, mixed>|null
     */
    public static function withIds(?array $doc): ?array
    {
        if ($doc === null) {
            return null;
        }

        $seen = [];

        return self::giveIds($doc, $seen);
    }

    /**
     * Blocks as a copy of their own: the same, every id new.
     *
     * @param  list<array<string, mixed>>  $blocks
     * @return list<array<string, mixed>>
     */
    public static function copied(array $blocks): array
    {
        $attribute = self::spec()['attribute'];
        $bare = function (array $node) use (&$bare, $attribute): array {
            unset($node['attrs'][$attribute]);

            if (isset($node['content']) && is_array($node['content'])) {
                $node['content'] = array_map(fn ($child) => is_array($child) ? $bare($child) : $child, $node['content']);
            }

            return $node;
        };
        $seen = [];

        return array_values(self::giveIds(['type' => 'doc', 'content' => array_map($bare, $blocks)], $seen)['content']);
    }

    /**
     * The ids in each synced block a block is or holds, by its ref_id: its
     * own, and those of the words that came with it (SyncedBlocks::shown).
     *
     * @param  array<string, mixed>  $node
     * @return array<string, list<string>>
     */
    public static function syncedIn(array $node): array
    {
        $found = [];
        $look = function (array $node, ?string $in) use (&$look, &$found): void {
            if (($node['type'] ?? null) === SyncedBlocks::NODE) {
                $in = (string) ($node['attrs']['ref'] ?? '');
            }

            if ($in !== null && ($id = self::idOf($node)) !== null) {
                $found[$in][] = $id;
            }

            foreach ($node['content'] ?? [] as $child) {
                if (is_array($child)) {
                    $look($child, $in);
                }
            }
        };
        $look($node, null);

        return $found;
    }

    /**
     * How many of each kind of thing the note holds -- pictures, videos,
     * tables, diagrams, maths -- leaving out the kinds that only hold words
     * (paragraphs, headings, lists), which come and go as anyone types.
     *
     * @param  array<string, mixed>|null  $doc
     * @return array<string, int>
     */
    public static function kinds(?array $doc): array
    {
        $kinds = [];

        $count = function (array $node) use (&$count, &$kinds): void {
            $type = (string) ($node['type'] ?? '');
            $kind = $type === 'codeBlock' && ($node['attrs']['language'] ?? 'plaintext') !== 'plaintext'
                ? 'codeBlock:'.$node['attrs']['language']
                : $type;

            if (! in_array($type, self::WORDS, true)) {
                $kinds[$kind] = ($kinds[$kind] ?? 0) + 1;
            }

            foreach ($node['content'] ?? [] as $child) {
                if (is_array($child)) {
                    $count($child);
                }
            }
        };

        foreach ($doc['content'] ?? [] as $block) {
            if (is_array($block)) {
                $count($block);
            }
        }

        return $kinds;
    }

    /**
     * What the editor fills in on opening a note written elsewhere (MCP,
     * Markdown), by kind of block ('*' for any): each value is the one the
     * block has when it leaves it out.
     */
    private const FILLED_IN = [
        '*' => [self::PDF_HIDDEN => false],
        'tableCell' => ['colspan' => 1, 'rowspan' => 1, 'colwidth' => null],
        'tableHeader' => ['colspan' => 1, 'rowspan' => 1, 'colwidth' => null],
        'orderedList' => ['start' => 1],
        'taskItem' => ['checked' => false],
        'link' => ['class' => null, 'title' => null, 'rel' => 'noopener noreferrer nofollow', 'target' => '_blank'],
    ];

    /**
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     */
    private static function blocks(?array $doc): array
    {
        return array_values(array_filter($doc['content'] ?? [], 'is_array'));
    }

    /**
     * Whether the block is left out when the note is printed.
     *
     * @param  array<string, mixed>  $node
     */
    private static function hiddenInPdf(array $node): bool
    {
        return ($node['attrs'][self::PDF_HIDDEN] ?? false) === true;
    }

    /**
     * @param  array<string, mixed>  $node
     */
    private static function idOf(array $node): ?string
    {
        $id = $node['attrs'][self::spec()['attribute']] ?? null;

        return is_string($id) ? $id : null;
    }

    /**
     * What kind of block it is, as a reader would name it.
     *
     * @param  array<string, mixed>  $block
     */
    private static function kindOf(array $block): string
    {
        $type = (string) ($block['type'] ?? 'paragraph');

        return match (true) {
            $type === 'heading' => 'heading '.($block['attrs']['level'] ?? 1),
            // A diagram, a board, trip, place, 3D model or song shown in the note,
            // or a link shown as a card, is a code block underneath
            $type === 'codeBlock' && in_array($block['attrs']['language'] ?? '', ['mermaid', 'circuit', 'plot', 'timing', 'board', 'trip', 'map', 'link', 'quiz', 'model', 'part', 'challenge', 'exercise', 'song', NoteToc::LANGUAGE], true) => $block['attrs']['language'],
            $type === 'pageBreak' => 'page break',
            default => $type,
        };
    }

    /**
     * What a block says, as plain words.
     *
     * @param  array<string, mixed>  $node
     */
    private static function text(array $node): string
    {
        $type = $node['type'] ?? '';

        if ($type === 'text') {
            return (string) ($node['text'] ?? '');
        }

        if ($type === 'image') {
            return (string) ($node['attrs']['alt'] ?? '');
        }

        if ($type === 'video') {
            return (string) ($node['attrs']['title'] ?? '');
        }

        if ($type === YouTube::NODE) {
            return (string) ($node['attrs']['caption'] ?? '');
        }

        if (in_array($type, ['blockMath', 'inlineMath'], true)) {
            return (string) ($node['attrs']['latex'] ?? '');
        }

        if ($type === 'formula') {
            return '{{ '.($node['attrs']['expression'] ?? '').' }}';
        }

        if ($type === PageLinks::NODE) {
            return (string) (($node['attrs']['text'] ?? '') ?: ($node['attrs']['title'] ?? ''));
        }

        $parts = array_map(fn ($child) => is_array($child) ? self::text($child) : '', $node['content'] ?? []);

        return trim(preg_replace('/\s+/u', ' ', implode(' ', $parts)) ?? '');
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  array<string, true>  $seen
     * @return array<string, mixed>
     */
    private static function giveIds(array $node, array &$seen): array
    {
        $spec = self::spec();

        if (in_array($node['type'] ?? null, $spec['types'], true)) {
            $id = $node['attrs'][$spec['attribute']] ?? null;

            if (! is_string($id) || $id === '' || isset($seen[$id])) {
                do {
                    $id = Str::lower(Str::random($spec['idLength']));
                } while (isset($seen[$id]));

                $node['attrs'][$spec['attribute']] = $id;
            }

            $seen[$id] = true;
        }

        foreach ($node['content'] ?? [] as $at => $child) {
            if (is_array($child)) {
                $node['content'][$at] = self::giveIds($child, $seen);
            }
        }

        return $node;
    }
}
