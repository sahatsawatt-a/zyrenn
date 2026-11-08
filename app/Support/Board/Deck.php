<?php

namespace App\Support\Board;

/**
 * A board's frames made into a deck: one look for every slide, a header and
 * footer written on each, the slide's number, and slides laid out from a
 * layout.
 *
 * One list, resources/js/features/boards/lib/deck.json, holds the themes and
 * layouts, read here and by the canvas (deck/deck.ts), so a slide is
 * laid out the same wherever it is asked for. What a board keeps is its
 * content's "deck": a theme by its id, any of its colours or typefaces said
 * otherwise, the header and footer, and whether slides are numbered. Those
 * are written on each slide where it is drawn, never saved onto it.
 */
class Deck
{
    /** A deck's colours, each a hex colour when said. */
    public const COLOURS = ['background', 'ink', 'muted', 'accent'];

    /** The words a header or footer can say, filled in on each slide. */
    public const NAMES = ['n', 'count', 'section', 'title', 'slide'];

    /** What a slide can be filled with, by its layout's parts. */
    public const SLOTS = ['kicker', 'title', 'subtitle', 'body', 'left', 'right', 'picture', 'number', 'caption', 'quote', 'by', 'formula'];

    /** The slots a formula goes under, and where it goes on a slide with a title alone. */
    private const FORMULA_UNDER = ['body', 'left'];

    /** No deck needs more slides than this added in one call. */
    public const MAX_SLIDES = 60;

    /**
     * @return array<string, mixed>
     */
    private static function library(): array
    {
        /** @var array<string, mixed>|null $library */
        static $library = null;

        return $library ??= json_decode(
            (string) file_get_contents(resource_path('js/features/boards/lib/deck.json')),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
    }

    /**
     * @return list<array<string, string>>
     */
    public static function themes(): array
    {
        return self::library()['themes'];
    }

    /**
     * @return list<string>
     */
    public static function themeIds(): array
    {
        return array_column(self::themes(), 'id');
    }

    /**
     * @return list<array{id: string, label: string, about: string, bare?: bool, section?: string, parts: list<array<string, mixed>>}>
     */
    public static function layouts(): array
    {
        return self::library()['layouts'];
    }

    /**
     * @return list<string>
     */
    public static function layoutIds(): array
    {
        return array_column(self::layouts(), 'id');
    }

    /**
     * Each layout in a line, with what it is filled from: for a tool's
     * description.
     */
    public static function described(): string
    {
        return collect(self::layouts())
            ->map(fn (array $layout) => "\"{$layout['id']}\" ({$layout['about']}"
                .($layout['parts'] !== [] ? ' Slots: '.implode(', ', array_column($layout['parts'], 'slot')) : '').')')
            ->implode('; ');
    }

    /**
     * The validation rules for a deck as a client sends it.
     *
     * @return array<string, array<int, mixed>>
     */
    public static function rules(string $key = 'deck'): array
    {
        $fonts = implode(',', BoardItems::FONTS);

        return [
            $key => ['sometimes', 'nullable', 'array'],
            "{$key}.theme" => ['nullable', 'string', 'in:'.implode(',', self::themeIds())],
            ...collect(self::COLOURS)->mapWithKeys(fn (string $colour) => ["{$key}.{$colour}" => ['nullable', 'string', 'max:32']])->all(),
            "{$key}.font" => ['nullable', 'string', 'in:'.$fonts],
            "{$key}.headingFont" => ['nullable', 'string', 'in:'.$fonts],
            "{$key}.header" => ['nullable', 'string', 'max:200'],
            "{$key}.footer" => ['nullable', 'string', 'max:200'],
            "{$key}.numbers" => ['nullable', 'boolean'],
            "{$key}.arranged" => ['nullable', 'in:row,1,2,3,4,5,6'],
        ];
    }

    /**
     * A board's deck, as it keeps it; null when it has none.
     *
     * @param  array<string, mixed>|null  $content
     * @return array<string, mixed>|null
     */
    public static function of(?array $content): ?array
    {
        $deck = $content['deck'] ?? null;

        return is_array($deck) && $deck !== [] ? self::clean($deck) : null;
    }

    /**
     * A board's content: its items, and its deck when it has one.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>|null  $deck
     * @return array<string, mixed>
     */
    public static function content(array $items, ?array $deck): array
    {
        return $deck === null ? ['items' => $items] : ['items' => $items, 'deck' => $deck];
    }

    /**
     * A deck changed: what is said over what it was. A field sent as null or
     * "" is taken away; one left out keeps what it had. Null when nothing is
     * left.
     *
     * @param  array<string, mixed>|null  $current
     * @param  array<string, mixed>  $given
     * @return array<string, mixed>|null
     */
    public static function merged(?array $current, array $given): ?array
    {
        $deck = [...($current ?? []), ...$given];

        return self::clean($deck) ?: null;
    }

    /**
     * Only what a deck can hold, with nothing empty in it.
     *
     * @param  array<string, mixed>  $deck
     * @return array<string, mixed>
     */
    private static function clean(array $deck): array
    {
        $kept = [];

        foreach (['theme', ...self::COLOURS, 'font', 'headingFont', 'header', 'footer'] as $field) {
            if (is_string($deck[$field] ?? null) && trim($deck[$field]) !== '') {
                $kept[$field] = $deck[$field];
            }
        }

        if (($deck['numbers'] ?? false) === true) {
            $kept['numbers'] = true;
        }

        // Its slides kept laid out: one row, or so many to a row (BoardSlides)
        $arranged = is_numeric($deck['arranged'] ?? null) ? (int) $deck['arranged'] : ($deck['arranged'] ?? null);

        if (BoardSlides::isAcross($arranged)) {
            $kept['arranged'] = $arranged;
        }

        return $kept;
    }

    /**
     * A deck's colours and typefaces: its theme's, with what it says over them.
     *
     * @param  array<string, mixed>|null  $deck
     * @return array<string, mixed>
     */
    public static function look(?array $deck): array
    {
        $themes = self::themes();
        $theme = collect($themes)->firstWhere('id', $deck['theme'] ?? null) ?? $themes[0];

        foreach ([...self::COLOURS, 'font', 'headingFont'] as $field) {
            if (is_string($deck[$field] ?? null) && $deck[$field] !== '') {
                $theme[$field] = $deck[$field];
            }
        }

        return $theme;
    }

    /**
     * Which kind a slide is (deck.ts, slideKind): a bare one the title
     * slide; one that begins a section that section's divider when it is no
     * more than a few words; any other content.
     *
     * @param  array<string, mixed>  $frame
     * @param  list<array<string, mixed>>  $items
     */
    public static function slideKind(array $frame, array $items = []): string
    {
        if ($frame['bare'] ?? false) {
            return 'title';
        }

        if (! is_string($frame['section'] ?? null) || trim($frame['section']) === '') {
            return 'content';
        }

        $on = array_filter($items, fn (array $item) => ($item['id'] ?? null) !== ($frame['id'] ?? null) && self::onFrame($item, $frame));

        return count($on) <= 3 && collect($on)->every(fn (array $item) => ($item['kind'] ?? null) === 'text') ? 'section' : 'content';
    }

    /**
     * A kind of slide's colours: the deck's look, with its theme's master
     * for that kind said over it, and what the deck says itself over both.
     *
     * @param  array<string, mixed>|null  $deck
     * @return array<string, mixed>
     */
    public static function kindLook(?array $deck, string $kind): array
    {
        $look = self::look($deck);
        $master = $look['masters'][$kind] ?? null;

        if (! is_array($master)) {
            return $look;
        }

        $tone = fn (string $tone): string => match ($tone) {
            'ink', 'muted', 'accent', 'background' => (string) $look[$tone],
            'accent2' => (string) ($look['accent2'] ?? $look['accent']),
            default => $tone,
        };

        foreach (self::COLOURS as $key) {
            if (is_string($deck[$key] ?? null) && $deck[$key] !== '') {
                continue;
            }

            $given = $master[$key] ?? null;

            if ($key === 'background' && is_array($given)) {
                $given = $given['from'] ?? null;
            }

            if (is_string($given)) {
                $look[$key] = $tone($given);
            }
        }

        return $look;
    }

    /**
     * Every slide in the deck's look, as changes by item id -- as the deck
     * panel's "Put every slide in this look" makes them (deck.ts,
     * slidesRestyled): each frame in its kind's background, the words on it
     * in its typefaces and colours, and a line or words on a see-through
     * shape that the background would swallow in its ink. Shapes and
     * pictures keep their own colours.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>|null  $deck
     * @return list<array<string, mixed>>
     */
    public static function restyled(array $items, ?array $deck): array
    {
        $frames = array_values(array_filter($items, fn (array $item) => ($item['kind'] ?? null) === 'frame'));
        $changes = [];

        foreach ($frames as $frame) {
            $changes[] = ['id' => $frame['id'], 'fill' => self::kindLook($deck, self::slideKind($frame, $items))['background'], 'gradient' => ''];
        }

        foreach ($items as $item) {
            $kind = $item['kind'] ?? null;

            if ($kind === 'frame' || ! isset($item['id'])) {
                continue;
            }

            $frame = collect($frames)->first(fn (array $one) => self::onFrame($item, $one));

            if ($frame === null) {
                continue;
            }

            $look = self::kindLook($deck, self::slideKind($frame, $items));

            if ($kind === 'text') {
                $changes[] = [
                    'id' => $item['id'],
                    'fontFamily' => (float) ($item['fontSize'] ?? 20) >= 30 ? $look['headingFont'] : $look['font'],
                    'color' => ($item['caps'] ?? false) ? $look['accent'] : $look['ink'],
                ];

                continue;
            }

            $change = [];
            $connector = in_array($kind, ['arrow', 'line'], true);
            $bare = ! isset($item['fill']) || $item['fill'] === 'transparent';

            if ($connector && self::faint($item['stroke'] ?? null, (string) $look['background'])) {
                $change['stroke'] = $look['ink'];
            }

            if (($connector || $bare) && filled($item['text'] ?? null) && self::faint($item['color'] ?? null, (string) $look['background'])) {
                $change['color'] = $look['ink'];
            }

            if ($change !== []) {
                $changes[] = ['id' => $item['id'], ...$change];
            }
        }

        return $changes;
    }

    /**
     * Whether an item's middle is on a frame (a line's, halfway between its ends).
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $frame
     */
    private static function onFrame(array $item, array $frame): bool
    {
        $x = (float) ($item['x'] ?? 0) + (float) ($item['width'] ?? 0) / 2;
        $y = (float) ($item['y'] ?? 0) + (float) ($item['height'] ?? 0) / 2;

        // A line has no place of its own: halfway between its ends
        if (is_array($item['from'] ?? null) && is_array($item['to'] ?? null) && isset($item['from']['x'], $item['to']['x'])) {
            $x = ((float) $item['from']['x'] + (float) $item['to']['x']) / 2;
            $y = ((float) $item['from']['y'] + (float) $item['to']['y']) / 2;
        }

        return $x >= (float) $frame['x'] && $x <= (float) $frame['x'] + (float) $frame['width']
            && $y >= (float) $frame['y'] && $y <= (float) $frame['y'] + (float) $frame['height'];
    }

    /** Whether a colour would be hard to see on a background: less than 2.2 to 1 apart. */
    private static function faint(mixed $colour, string $background): bool
    {
        $light = function (mixed $colour): ?float {
            if (! is_string($colour) || ! preg_match('/^#([0-9a-f]{3}|[0-9a-f]{6})$/i', $colour, $m)) {
                return null;
            }

            $hex = strlen($m[1]) === 3 ? preg_replace('/(.)/', '$1$1', $m[1]) : $m[1];
            $channels = array_map(function (string $pair): float {
                $c = hexdec($pair) / 255;

                return $c <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
            }, str_split((string) $hex, 2));

            return 0.2126 * $channels[0] + 0.7152 * $channels[1] + 0.0722 * $channels[2];
        };

        [$a, $b] = [$light($colour), $light($background)];

        return $a !== null && $b !== null && (max($a, $b) + 0.05) / (min($a, $b) + 0.05) < 2.2;
    }

    /**
     * Where the next slide goes: to the right of the right-most frame, level
     * with it; at the board's corner on a board with none.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array{x: float, y: float}
     */
    public static function nextSlideAt(array $items): array
    {
        $last = null;

        foreach ($items as $item) {
            if (($item['kind'] ?? null) !== 'frame' || ! is_numeric($item['x'] ?? null)) {
                continue;
            }

            $right = (float) $item['x'] + (float) ($item['width'] ?? 0);

            if ($last === null || $right > $last['right']) {
                $last = ['right' => $right, 'y' => (float) ($item['y'] ?? 0)];
            }
        }

        return $last === null ? ['x' => 0.0, 'y' => 0.0] : ['x' => $last['right'] + 80, 'y' => $last['y']];
    }

    /**
     * Slides as a client asks for them, as the items to put on the board: a
     * frame for each, in the deck's background, and a text for each of its
     * layout's parts -- set in the deck's typefaces and colours -- filled
     * with what the slide says for it. A part said nothing for is left off.
     *
     * Each slide goes to the right of the last; a frame gets the slide's
     * "id" (made up when left out), and its parts that id and their slot:
     * "intro-title", "intro-body", to change later with update_items.
     *
     * @param  list<array<string, mixed>>  $slides
     * @param  list<array<string, mixed>>  $items  what is on the board already, or about to be
     * @param  array<string, mixed>|null  $deck
     * @return list<array<string, mixed>>
     */
    public static function slideSpecs(array $slides, array $items, ?array $deck): array
    {
        $look = self::look($deck);
        $layouts = array_column(self::layouts(), null, 'id');
        $roles = self::library()['roles'];
        $taken = array_flip(array_filter(array_column($items, 'id'), 'is_string'));
        $specs = [];
        $made = 0;

        foreach ($slides as $slide) {
            $layout = $layouts[$slide['layout'] ?? 'title-body'] ?? $layouts['title-body'];
            // In its kind of slide's colours, in a designed theme
            $look = self::kindLook($deck, ($slide['bare'] ?? $layout['bare'] ?? false) ? 'title' : (isset($layout['section']) ? 'section' : 'content'));
            $at = self::nextSlideAt([...$items, ...$specs]);

            // The client's own id, or the next "slideN" nothing has
            $id = is_string($slide['id'] ?? null) && $slide['id'] !== '' ? $slide['id'] : null;

            while ($id === null) {
                $id = isset($taken['slide'.(++$made)]) ? null : 'slide'.$made;
            }

            $taken[$id] = true;
            $words = fn (string $slot) => is_string($slide[$slot] ?? null) ? trim($slide[$slot]) : '';

            $frame = [
                'id' => $id,
                'kind' => 'frame',
                'x' => $at['x'],
                'y' => $at['y'],
                'width' => (float) self::library()['frame']['width'],
                'height' => (float) self::library()['frame']['height'],
                'fill' => $look['background'],
                'text' => $words('title') ?: $layout['label'],
            ];

            if ($layout['bare'] ?? false) {
                $frame['bare'] = true;
            }

            if (isset($layout['section']) && $words($layout['section']) !== '') {
                $frame['section'] = $words($layout['section']);
            }

            foreach (['notes', 'section', 'src'] as $field) {
                if (is_string($slide[$field] ?? null) && $slide[$field] !== '') {
                    $frame[$field] = $slide[$field];
                }
            }

            if (is_bool($slide['bare'] ?? null)) {
                $frame['bare'] = $slide['bare'];
            }

            $specs[] = $frame;

            // A formula, typeset: under the words of the slide's body (they
            // keep the top of its box), or in it whole when it has none, or
            // under a title that is alone
            $formula = $words('formula');
            $under = null;

            if ($formula !== '') {
                $under = collect($layout['parts'])->first(fn (array $part) => in_array($part['slot'], self::FORMULA_UNDER, true))
                    ?? (($layout['id'] ?? null) === 'title-only' ? ['slot' => '', 'x' => 56, 'y' => 124, 'width' => 848, 'height' => 360] : null);
            }

            $shared = $under !== null && $under['slot'] !== '' && $words($under['slot']) !== '';

            foreach ($layout['parts'] as $part) {
                $text = $words($part['slot']);

                if ($text === '') {
                    continue;
                }

                $box = [
                    'id' => "{$id}-{$part['slot']}",
                    'x' => $at['x'] + $part['x'],
                    'y' => $at['y'] + $part['y'],
                    'width' => (float) $part['width'],
                    'height' => (float) $part['height'] * ($shared && $part['slot'] === $under['slot'] ? 0.6 : 1),
                ];

                // A picture's part takes a picture's address, and fills its box
                if ($part['role'] === 'picture') {
                    $specs[] = [...$box, 'kind' => 'image', 'src' => $text, 'fit' => 'cover'];

                    continue;
                }

                $role = $roles[$part['role']] ?? [];
                $specs[] = [
                    ...$box,
                    'kind' => 'text',
                    'text' => $text,
                    'fontSize' => (float) ($role['fontSize'] ?? 20),
                    'fontFamily' => ($role['font'] ?? 'body') === 'heading' ? $look['headingFont'] : $look['font'],
                    'color' => $look[$role['color'] ?? 'ink'],
                    'rich' => (bool) ($role['rich'] ?? false),
                    ...(($role['caps'] ?? false) ? ['caps' => true] : []),
                    ...(isset($role['letterSpacing']) ? ['letterSpacing' => (float) $role['letterSpacing']] : []),
                ];
            }

            if ($under !== null) {
                $top = (float) $under['height'] * ($shared ? 0.62 : 0);
                $specs[] = [
                    'id' => "{$id}-formula",
                    'kind' => 'math',
                    'text' => $formula,
                    'x' => $at['x'] + $under['x'],
                    'y' => $at['y'] + $under['y'] + $top,
                    'width' => (float) $under['width'],
                    'height' => (float) $under['height'] - $top,
                    'fontSize' => 34.0,
                    'color' => $look['ink'],
                ];
            }
        }

        return $specs;
    }
}
