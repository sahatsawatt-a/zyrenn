<?php

namespace App\Support\Guide;

use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Support\Facades\File;

/**
 * The guide to the app, read inside it: one Markdown file a topic in
 * resources/guide, written with the feature it explains and shipped with it.
 *
 * A file is named "<order>-<slug>.md" -- the order is only where it comes in
 * the list -- and opens with its title as a "# " line. The rest is drawn by
 * the note editor, so anything a note can hold over MCP a topic can too.
 *
 * A topic can go deeper in parts of its own: the files in a folder named as
 * the topic is ("02-notes/03-math.md" beside "02-notes.md"), read at
 * "notes/math".
 *
 * Topics are listed by what they are for (SECTIONS), which is also the order
 * they are read in; one not named there comes last, under "More".
 *
 * @phpstan-type Part array{slug: string, title: string}
 * @phpstan-type Topic array{slug: string, title: string, section: string, parts: list<Part>}
 */
class Guide
{
    /** What the topics are for, in the order they are read. */
    public const SECTIONS = [
        'Start here' => ['getting-started', 'dashboard', 'build-something'],
        'Write and plan' => ['notes', 'tables', 'spreadsheets', 'exercises', 'maps-and-trips'],
        'Draw and build' => ['boards', 'prototypes', 'designs', 'laser-cad', 'circuits', 'parts'],
        'Files, video and sound' => ['drive', 'media-editor', 'music'],
        'Talk' => ['chat', 'inbox', 'planner'],
        'Automate' => ['workflows', 'ai-agents', 'knowledge', 'browser-checks'],
        'Teams' => ['projects', 'product'],
        'Lab and settings' => ['lab', 'downloader', 'settings'],
    ];

    /** How much of a page's words search looks through. */
    private const SEARCHED = 20000;

    /**
     * Every topic, by section, with its parts.
     *
     * @return list<Topic>
     */
    public static function topics(): array
    {
        $topics = array_map(
            fn (string $path) => [
                'slug' => self::slug($path),
                'title' => self::read($path)[0],
                'section' => self::sectionOf(self::slug($path)),
                'parts' => array_map(
                    fn (string $part) => ['slug' => self::slug($path).'/'.self::slug($part), 'title' => self::read($part)[0]],
                    self::files(self::folder($path)),
                ),
            ],
            self::files(resource_path('guide')),
        );

        $order = array_merge(...array_values(self::SECTIONS));
        $place = fn (string $slug) => ($at = array_search($slug, $order, true)) === false ? PHP_INT_MAX : $at;
        usort($topics, fn (array $a, array $b) => $place($a['slug']) <=> $place($b['slug']));

        return $topics;
    }

    private static function sectionOf(string $slug): string
    {
        foreach (self::SECTIONS as $section => $slugs) {
            if (in_array($slug, $slugs, true)) {
                return $section;
            }
        }

        return 'More';
    }

    /**
     * Every page's plain words, to search: only sent when someone searches.
     *
     * @return list<array{slug: string, title: string, in: string|null, words: string}>
     */
    public static function searchable(): array
    {
        $pages = [];

        foreach (self::topics() as $topic) {
            foreach ([$topic, ...$topic['parts']] as $page) {
                $found = self::topic($page['slug']);
                $pages[] = [
                    'slug' => $page['slug'],
                    'title' => $page['title'],
                    'in' => $page === $topic ? null : $topic['title'],
                    'words' => mb_substr(self::wordsOf($found['doc'] ?? []), 0, self::SEARCHED),
                ];
            }
        }

        return $pages;
    }

    /**
     * The words of a note document, with spaces between its blocks.
     *
     * @param  array<string, mixed>  $node
     */
    private static function wordsOf(array $node): string
    {
        $text = is_string($node['text'] ?? null) ? $node['text'] : '';

        foreach ((array) ($node['content'] ?? []) as $child) {
            if (is_array($child)) {
                $text .= self::wordsOf($child).' ';
            }
        }

        return trim((string) preg_replace('/\s+/', ' ', $text));
    }

    /**
     * One topic or part with its body as a note document, or null when there
     * is none by that name. A part says which topic it is in.
     *
     * @return array{slug: string, title: string, doc: array<string, mixed>, in: array{slug: string, title: string}|null}|null
     */
    public static function topic(string $slug): ?array
    {
        [$name, $part] = array_pad(explode('/', $slug, 2), 2, null);
        $topic = self::find(resource_path('guide'), $name);

        if ($topic === null) {
            return null;
        }

        $path = $part === null ? $topic : self::find(self::folder($topic), $part);

        if ($path === null) {
            return null;
        }

        [$title, $body] = self::read($path);

        return [
            'slug' => $slug,
            'title' => $title,
            'doc' => TiptapMarkdown::toDoc($body),
            'in' => $part === null ? null : ['slug' => $name, 'title' => self::read($topic)[0]],
        ];
    }

    private static function find(string $folder, string $slug): ?string
    {
        foreach (self::files($folder) as $path) {
            if (self::slug($path) === $slug) {
                return $path;
            }
        }

        return null;
    }

    /** Where a topic's parts are kept: the folder named as its file is. */
    private static function folder(string $path): string
    {
        return substr($path, 0, -strlen('.md'));
    }

    /**
     * @return list<string>
     */
    private static function files(string $folder): array
    {
        $files = File::glob($folder.'/*.md');
        sort($files);

        return $files;
    }

    private static function slug(string $path): string
    {
        return (string) preg_replace('/^\d+-/', '', basename($path, '.md'));
    }

    /**
     * A file's title and what follows it.
     *
     * @return array{string, string}
     */
    private static function read(string $path): array
    {
        $text = ltrim(File::get($path));

        if (preg_match('/^# +(.+)\R?/', $text, $found)) {
            return [trim($found[1]), ltrim(substr($text, strlen($found[0])))];
        }

        return [self::slug($path), $text];
    }
}
