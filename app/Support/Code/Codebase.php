<?php

namespace App\Support\Code;

use ZipArchive;

/**
 * A codebase as a zip -- a GitHub repository downloaded whole, or one put in
 * the Drive -- read file by file: only the files asked for, never what is
 * built, bundled or brought in (vendor, node_modules, a build), nor what is
 * not text.
 *
 * A pattern is a path with * for any part of a name and ** for any folders:
 * "app/**", "*.php", "resources/js/**.vue". One without a slash is matched
 * against the file's name alone, wherever it is.
 */
final class Codebase
{
    /** Left out unless asked for by name: what nobody wrote by hand here. */
    public const LEFT_OUT = [
        '**/.git/**', '**/vendor/**', '**/node_modules/**', '**/dist/**', '**/build/**', '**/.next/**', '**/.nuxt/**',
        '**/coverage/**', '**/storage/**', '**/bootstrap/cache/**', '**/__pycache__/**', '**/.venv/**', '**/target/**',
        '*.min.js', '*.min.css', '*.map', '*.lock', 'package-lock.json', 'composer.lock', 'yarn.lock', 'pnpm-lock.yaml',
    ];

    /** A file larger than this is left out: generated, or data. */
    public const MOST_BYTES = 512 * 1024;

    /** At most this many files are read from one codebase. */
    public const MOST_FILES = 20000;

    /** By its name's ending, what a file is written in. */
    private const LANGUAGES = [
        'php' => 'php', 'js' => 'javascript', 'mjs' => 'javascript', 'cjs' => 'javascript', 'jsx' => 'javascript',
        'ts' => 'typescript', 'tsx' => 'typescript', 'vue' => 'vue', 'svelte' => 'svelte',
        'py' => 'python', 'rb' => 'ruby', 'go' => 'go', 'rs' => 'rust', 'java' => 'java', 'kt' => 'kotlin', 'kts' => 'kotlin',
        'swift' => 'swift', 'c' => 'c', 'h' => 'c', 'cc' => 'cpp', 'cpp' => 'cpp', 'hpp' => 'cpp', 'cs' => 'csharp',
        'dart' => 'dart', 'scala' => 'scala', 'lua' => 'lua', 'sh' => 'shell', 'bash' => 'shell', 'ino' => 'cpp',
        'sql' => 'sql', 'css' => 'css', 'scss' => 'css', 'less' => 'css', 'html' => 'html', 'blade.php' => 'php',
        'yml' => 'yaml', 'yaml' => 'yaml', 'json' => 'json', 'md' => 'markdown', 'txt' => 'text',
    ];

    /** What is never text, by its name's ending. */
    private const NOT_TEXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svgz', 'pdf', 'zip', 'gz', 'tar', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp3', 'mp4', 'wav', 'ogg', 'webm', 'mov', 'exe', 'dll', 'so', 'dylib', 'bin', 'class', 'jar', 'pyc', 'stl', 'glb', 'gltf', '3mf'];

    /**
     * Each file of the zip asked for: its path (without the one folder a
     * download puts everything in), what it is written in, and its text.
     *
     * @param  list<string>  $only  patterns a file has to match one of; none, every file
     * @param  list<string>  $not  patterns it must match none of, beside LEFT_OUT
     * @return \Generator<int, array{path: string, language: string, text: string}>
     */
    public static function files(string $zip, array $only = [], array $not = []): \Generator
    {
        $archive = new ZipArchive;

        if ($archive->open($zip, ZipArchive::RDONLY) !== true) {
            throw new CodeFailed('That file is not a zip that can be read.');
        }

        try {
            $names = [];

            for ($at = 0; $at < $archive->numFiles; $at++) {
                $name = (string) $archive->getNameIndex($at);

                if (! str_ends_with($name, '/')) {
                    $names[$at] = $name;
                }
            }

            $top = self::sharedTop(array_values($names));
            $count = 0;

            foreach ($names as $at => $name) {
                $path = $top !== '' ? substr($name, strlen($top)) : $name;
                $stat = $archive->statIndex($at);

                if (
                    $path === ''
                    || ($stat['size'] ?? 0) > self::MOST_BYTES
                    || self::notText($path)
                    || ($only !== [] && ! self::matchesAny($path, $only))
                    || self::matchesAny($path, [...array_filter(self::LEFT_OUT, fn (string $pattern) => ! self::asked($pattern, $only)), ...$not])
                ) {
                    continue;
                }

                $text = (string) $archive->getFromIndex($at);

                // Bytes, after all: a NUL in its start
                if (str_contains(substr($text, 0, 8000), "\0")) {
                    continue;
                }

                yield ['path' => $path, 'language' => self::language($path), 'text' => $text];

                if (++$count >= self::MOST_FILES) {
                    return;
                }
            }
        } finally {
            $archive->close();
        }
    }

    /** What a file is written in, by its name; "text" when that is not known. */
    public static function language(string $path): string
    {
        $name = strtolower(basename($path));

        if (str_ends_with($name, '.blade.php')) {
            return 'php';
        }

        return self::LANGUAGES[pathinfo($name, PATHINFO_EXTENSION)] ?? 'text';
    }

    /**
     * Whether a path matches any of the patterns.
     *
     * @param  list<string>  $patterns
     */
    public static function matchesAny(string $path, array $patterns): bool
    {
        foreach ($patterns as $pattern) {
            $pattern = trim($pattern);

            if ($pattern === '') {
                continue;
            }

            $against = str_contains($pattern, '/') ? '/'.ltrim($path, '/') : basename($path);

            if (preg_match(self::regex($pattern), $against) === 1) {
                return true;
            }
        }

        return false;
    }

    /**
     * Patterns written with commas between or one on a line.
     *
     * @return list<string>
     */
    public static function patterns(string $written): array
    {
        return array_values(array_filter(array_map(trim(...), preg_split('/[\n,]+/', $written) ?: [])));
    }

    private static function regex(string $pattern): string
    {
        // A pattern with a slash is held to the whole path, from its start
        $anchored = str_contains($pattern, '/') ? '/'.ltrim(preg_replace('#^\*\*/#', '', $pattern) ?? '', '/') : $pattern;
        $leading = str_starts_with($pattern, '**/');
        $parts = preg_split('/(\*\*\/?|\*|\?)/', $anchored, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];
        $regex = '';

        foreach ($parts as $part) {
            $regex .= match ($part) {
                '**', '**/' => '.*',
                '*' => '[^/]*',
                '?' => '[^/]',
                default => preg_quote($part, '#'),
            };
        }

        // "**/vendor/**" is a vendor folder at any depth
        return '#^'.($leading ? '(?:/.*)?' : '').$regex.'$#i';
    }

    /**
     * Whether a left-out pattern is asked for by name: "vendor/**" brings vendor back.
     *
     * @param  list<string>  $only
     */
    private static function asked(string $leftOut, array $only): bool
    {
        $folder = trim(str_replace(['**/', '/**', '*'], '', $leftOut), '/');

        foreach ($only as $pattern) {
            if ($folder !== '' && str_contains($pattern, $folder)) {
                return true;
            }
        }

        return false;
    }

    private static function notText(string $path): bool
    {
        return in_array(strtolower(pathinfo($path, PATHINFO_EXTENSION)), self::NOT_TEXT, true);
    }

    /**
     * The one folder every name starts in, as a GitHub download has them
     * ("owner-repo-1a2b3c/"); "" when they share none.
     *
     * @param  list<string>  $names
     */
    private static function sharedTop(array $names): string
    {
        if ($names === []) {
            return '';
        }

        $first = explode('/', $names[0])[0].'/';

        if ($first === $names[0].'/') {
            return '';
        }

        foreach ($names as $name) {
            if (! str_starts_with($name, $first)) {
                return '';
            }
        }

        return $first;
    }
}
