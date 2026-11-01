<?php

namespace App\Support\Board\Items;

use App\Support\Board\BoardRows;
use App\Support\Board\Shapes;

/**
 * BoardItems: the full canvas item each kind starts as, with the defaults the
 * toolbar gives it -- what a client leaves out is filled in from here, and
 * what equals it is left out of the short form.
 */
trait StartsBlank
{
    /** Sticky notes are dealt out of this pack, as they are on the canvas. */
    private const STICKY_COLOURS = ['#fde68a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#ddd6fe'];

    /**
     * What a whole item says beyond where it is and what it is, as the pages
     * that start a board with something on it -- a circuit's bench and
     * parts, a prototype's screens, a CAD sheet -- write it.
     */
    public const PLAIN = [
        'fill' => '#ffffff', 'stroke' => '#e2e8f0', 'locked' => false,
        'to' => null, 'fit' => 'fill', 'src' => '', 'from' => null, 'rich' => false, 'align' => 'center',
        'hidden' => false, 'points' => [], 'endHead' => 'arrow', 'padding' => 12,
        'routing' => 'elbow', 'fontSize' => 16, 'headSize' => 10, 'rotation' => 0, 'lineStyle' => 'solid',
        'lineWidth' => 2, 'pdfHidden' => false, 'startHead' => 'none', 'fontFamily' => 'sans', 'verticalAlign' => 'middle',
        'symbol' => '', 'on' => false,
    ];

    /**
     * A full canvas item of this kind, with nothing said about it yet.
     *
     * @return array<string, mixed>
     */
    private static function blank(string $kind, int $index): array
    {
        $base = [
            'id' => '',
            'kind' => $kind,
            'x' => 0.0,
            'y' => 0.0,
            'width' => 200.0,
            'height' => 140.0,
            'rotation' => 0.0,
            'fill' => '#ffffff',
            'stroke' => '#cbd5e1',
            'text' => '',
            'fontSize' => 16.0,
            'fontFamily' => 'sans',
            'padding' => 12.0,
            'rich' => false,
            'align' => 'center',
            'verticalAlign' => 'middle',
            'points' => [],
            'hidden' => false,
            'locked' => false,
            'pdfHidden' => false,
            'src' => '',
            'fit' => 'fill',
            'from' => null,
            'to' => null,
            'routing' => 'elbow',
            'lineStyle' => 'solid',
            'lineWidth' => 2.0,
            'startHead' => 'none',
            'endHead' => 'arrow',
            'headSize' => 10.0,
        ];

        return match ($kind) {
            // 16:9, so a frame reads as a slide
            'frame' => [...$base, 'width' => 960.0, 'height' => 540.0, 'stroke' => '#94a3b8'],
            'sticky' => [...$base, 'width' => 180.0, 'height' => 180.0, 'stroke' => 'transparent',
                'fill' => self::STICKY_COLOURS[$index % count(self::STICKY_COLOURS)]],
            'text' => [...$base, 'width' => 260.0, 'height' => 40.0, 'fill' => 'transparent',
                'stroke' => 'transparent', 'fontSize' => 28.0, 'padding' => 0.0, 'align' => 'left', 'verticalAlign' => 'top'],
            'ellipse' => [...$base, 'width' => 200.0, 'height' => 200.0],
            'star' => [...$base, 'width' => 180.0, 'height' => 180.0, 'fill' => '#fde68a'],
            'image' => [...$base, 'width' => 200.0, 'height' => 200.0, 'fill' => 'transparent', 'stroke' => 'transparent'],
            // 16:9, the shape most videos are; it plays on the board with black bars round any other
            'video' => [...$base, 'width' => 480.0, 'height' => 270.0, 'fill' => '#000000', 'stroke' => 'transparent'],
            // A formula is its own picture: no box, no outline, just the maths
            'math' => [...$base, 'width' => 260.0, 'height' => 90.0, 'fill' => 'transparent',
                'stroke' => 'transparent', 'fontSize' => 24.0],
            'cylinder' => [...$base, 'width' => 180.0, 'height' => 200.0, 'fill' => '#e0e7ff', 'stroke' => '#6366f1'],
            // Drawn in ink, with its name and value set small beside it; its size is its symbol's own
            self::SYMBOL => [...$base, 'symbol' => '', 'on' => false, 'width' => 80.0, 'height' => 40.0, 'fill' => 'transparent',
                'stroke' => '#0f172a', 'fontSize' => 13.0, 'padding' => 0.0],
            self::CONNECTOR, 'draw' => [...$base, 'width' => 0.0, 'height' => 0.0, 'fill' => 'transparent', 'stroke' => '#0f172a'],
            // A line until it is given a fill: open paths are lines, closed ones shapes
            self::PATH => [...$base, 'd' => '', 'viewWidth' => 1.0, 'viewHeight' => 1.0, 'fill' => 'transparent', 'stroke' => '#0f172a', 'lineWidth' => 3.0],
            // A shape from the library starts as the library says, as it does from the toolbar
            default => self::fromLibrary($kind, $base),
        };
    }

    /**
     * A shape from the library as it starts: the library's own size, colours
     * and words, and for a table or a class the rows it begins with.
     *
     * @param  array<string, mixed>  $base
     * @return array<string, mixed>
     */
    private static function fromLibrary(string $kind, array $base): array
    {
        $item = [...$base, ...Shapes::defaults($kind)];
        $rows = BoardRows::kindOf($kind);

        if ($rows !== null) {
            $item['rows'] = BoardRows::fromSpec(is_array($item['rows'] ?? null) ? $item['rows'] : [], $rows);
            $item['height'] = BoardRows::height($item);
        }

        return $item;
    }
}
