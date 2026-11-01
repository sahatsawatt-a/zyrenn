<?php

namespace App\Support\Board\Items;

use App\Support\Board\BoardActions;
use App\Support\Board\BoardPins;
use App\Support\Board\BoardRows;
use App\Support\Board\Shapes;

/**
 * BoardItems: a board's items read back in the short form a client writes,
 * each field said only where it is not what the kind starts as.
 */
trait WritesSpecs
{
    /**
     * The board's items in the short form, small enough to read and safe to
     * send back: a field left out keeps whatever the canvas has stored.
     *
     * @param  array<string, mixed>|null  $content
     * @return list<array<string, mixed>>
     */
    public static function toSpec(?array $content): array
    {
        $items = is_array($content['items'] ?? null) ? $content['items'] : [];
        $specs = [];

        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }

            $kind = (string) ($item['kind'] ?? '');

            $specs[] = [
                ...self::shapeOf($item, $kind),
                ...self::looksOf($item, $kind),
                ...self::playOf($item),
                ...self::paintOf($item, $kind),
                ...($kind === self::CONNECTOR ? self::endsOf($item) : []),
            ];
        }

        return $specs;
    }

    /**
     * What an item is and where: its box, its part, its ink or path, its
     * words and its rows.
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private static function shapeOf(array $item, string $kind): array
    {
        $spec = [
            'id' => (string) ($item['id'] ?? ''),
            'kind' => $kind,
        ];

        if ($kind !== self::CONNECTOR) {
            $spec += [
                'x' => self::round($item['x'] ?? 0),
                'y' => self::round($item['y'] ?? 0),
                'width' => self::round($item['width'] ?? 0),
                'height' => self::round($item['height'] ?? 0),
            ];
        }

        if ($kind === self::SYMBOL) {
            $spec['symbol'] = (string) ($item['symbol'] ?? '');
        }

        // A pencil stroke's ink, from its first point: without it, changed
        // or written again, it would be drawn as nothing -- and how heavy
        if ($kind === 'draw' && is_array($item['points'] ?? null)) {
            $spec['points'] = array_map(fn ($value) => round((float) $value, 1), array_values($item['points']));

            if (is_array($item['pressures'] ?? null) && $item['pressures'] !== []) {
                $spec['pressures'] = array_map(fn ($value) => round((float) $value, 2), array_values($item['pressures']));
            }
        }

        // A path's points, in its own box, and how big that box is
        if ($kind === self::PATH) {
            $spec['d'] = (string) ($item['d'] ?? '');
            $spec['viewWidth'] = round((float) ($item['viewWidth'] ?? 1), 2);
            $spec['viewHeight'] = round((float) ($item['viewHeight'] ?? 1), 2);
        }

        if (trim((string) ($item['text'] ?? '')) !== '') {
            $spec['text'] = (string) $item['text'];
        }

        // What is inside a table or a class, a row at a time
        if (BoardRows::kindOf($kind) !== null && is_array($item['rows'] ?? null)) {
            $spec['rows'] = BoardRows::toSpec($item['rows'], (string) BoardRows::kindOf($kind));
        }

        return $spec;
    }

    /**
     * How it is drawn: its design, colour, shadow and hand-drawn look, what
     * it is painted with beyond its colours, the slide it belongs to, and a
     * slide's animations.
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private static function looksOf(array $item, string $kind): array
    {
        $spec = [];
        $variant = $item['variant'] ?? 'top';

        if ($variant === 'left' || ($variant !== 'classic' && in_array($variant, Shapes::designs($kind), true))) {
            $spec['variant'] = $variant;
        }

        if (is_string($item['color'] ?? null) && $item['color'] !== '') {
            $spec['color'] = $item['color'];
        }

        if (($item['shadow'] ?? false) === true) {
            $spec['shadow'] = true;
        }

        if (is_numeric($item['sketch'] ?? null) && (int) $item['sketch'] > 0) {
            $spec['sketch'] = (int) $item['sketch'];

            if (is_string($item['hatch'] ?? null) && $item['hatch'] !== 'solid') {
                $spec['hatch'] = $item['hatch'];
            }
        }

        // Kept to a fraction: opacity and a focus run from 0 to 1
        foreach (self::LOOKS as $look) {
            if (is_numeric($item[$look] ?? null)) {
                $spec[$look] = round((float) $item[$look], 3);
            }
        }

        foreach (self::WORDS as $words) {
            if (is_string($item[$words] ?? null) && $item[$words] !== '') {
                $spec[$words] = $item[$words];
            }
        }

        if (is_string($item['slide'] ?? null) && $item['slide'] !== '') {
            $spec['slide'] = $item['slide'];
        }

        if (is_array($item['broken'] ?? null) && $item['broken'] !== []) {
            $spec['broken'] = array_values($item['broken']);
        }

        foreach (self::STOPS as $stops) {
            if (is_array($item[$stops] ?? null) && $item[$stops] !== []) {
                $spec[$stops] = $item[$stops];
            }
        }

        foreach (['hug', 'caps'] as $flag) {
            if (($item[$flag] ?? false) === true) {
                $spec[$flag] = true;
            }
        }

        if (is_array($item['build'] ?? null) && $item['build'] !== []) {
            $spec['build'] = $item['build'];
        }

        if (is_string($item['transition'] ?? null) && $item['transition'] !== 'glide') {
            $spec['transition'] = $item['transition'];
        }

        return $spec;
    }

    /**
     * What it does in Play, and how it takes part.
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private static function playOf(array $item): array
    {
        $spec = [];
        $link = BoardActions::clean($item['link'] ?? null);
        $when = BoardActions::when($item['when'] ?? null);
        $screen = BoardActions::screen($item['screen'] ?? null);

        if ($link !== null) {
            $spec['link'] = $link;
        }

        if ($when !== []) {
            $spec['when'] = $when;
        }

        if ($screen !== []) {
            $spec['screen'] = $screen;
        }

        $repeat = BoardActions::repeat($item['repeat'] ?? null);

        if ($repeat !== null) {
            $spec['repeat'] = $repeat;
        }

        if (in_array($item['fixed'] ?? null, self::FIXED, true)) {
            $spec['fixed'] = $item['fixed'];
        }

        if (($item['startsHidden'] ?? false) === true) {
            $spec['startsHidden'] = true;
        }

        foreach (['field', 'choice'] as $name) {
            if (is_string($item[$name] ?? null) && $item[$name] !== '') {
                $spec[$name] = $item[$name];
            }
        }

        return $spec;
    }

    /**
     * Its colours, sizes, marks and how its words sit, where they are not
     * what the kind starts as; and its picture.
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private static function paintOf(array $item, string $kind): array
    {
        $spec = [];
        $default = self::blank($kind, 0);

        foreach (['fill', 'stroke'] as $colour) {
            $value = (string) ($item[$colour] ?? '');

            // "transparent" is said where it was chosen -- a shape made
            // see-through -- not where the kind never has one, as text
            if ($value !== '' && ($value !== 'transparent' || $default[$colour] !== 'transparent')) {
                $spec[$colour] = $value;
            }
        }

        // A symbol's words are set small beside it, always the same size
        foreach (['rotation' => 0, 'fontSize' => $kind === self::SYMBOL ? 13 : 16, 'lineWidth' => 2, 'headSize' => 10] as $number => $start) {
            if (isset($item[$number]) && self::round($item[$number]) !== (float) $start) {
                $spec[$number] = self::round($item[$number]);
            }
        }

        // Pencil ink is as heavy as its own width says
        if ($kind === 'draw') {
            unset($spec['lineWidth']);

            if (is_numeric($item['inkWidth'] ?? null) && (float) $item['inkWidth'] !== 3.0) {
                $spec['lineWidth'] = self::round($item['inkWidth']);
            }
        }

        foreach (['hidden', 'locked', 'rich', 'pdfHidden', 'on', 'bare'] as $flag) {
            if (($item[$flag] ?? false) === true) {
                $spec[$flag] = true;
            }
        }

        foreach (['align', 'verticalAlign', 'fit', 'fontFamily'] as $placing) {
            if (isset($item[$placing]) && $item[$placing] !== $default[$placing]) {
                $spec[$placing] = (string) $item[$placing];
            }
        }

        if (isset($item['padding']) && self::round($item['padding']) !== $default['padding']) {
            $spec['padding'] = self::round($item['padding']);
        }

        // A picture is a data URL of its own bytes, far too big to report.
        // Saying it is there is enough: send the item back without a "src"
        // and it keeps the picture it has.
        if (($item['src'] ?? '') !== '') {
            $src = (string) $item['src'];
            $spec += str_starts_with($src, 'data:') ? ['has_picture' => true] : ['src' => $src];
        }

        return $spec;
    }

    /**
     * A connector's ends, and how it runs where that is not the default.
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private static function endsOf(array $item): array
    {
        $spec = [
            'from' => BoardPins::endpointSpec($item['from'] ?? null),
            'to' => BoardPins::endpointSpec($item['to'] ?? null),
        ];

        foreach (['routing' => 'elbow', 'lineStyle' => 'solid', 'startHead' => 'none', 'endHead' => 'arrow'] as $field => $default) {
            if (($item[$field] ?? $default) !== $default) {
                $spec[$field] = (string) $item[$field];
            }
        }

        return $spec;
    }
}
