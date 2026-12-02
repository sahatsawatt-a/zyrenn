<?php

namespace App\Support\Board;

use App\Support\Board\Items\ActsInPlay;
use App\Support\Board\Items\ChangesItems;
use App\Support\Board\Items\ChecksSpecs;
use App\Support\Board\Items\DrawsInk;
use App\Support\Board\Items\FillsItems;
use App\Support\Board\Items\StartsBlank;
use App\Support\Board\Items\WritesSpecs;

/**
 * Translates between the board canvas's items and the short form MCP clients
 * read and write.
 *
 * A canvas item (resources/js/features/boards/model/items.ts) carries twenty-odd
 * fields, most of which matter to one kind of shape only. A client sends the
 * few that say what it wants -- a kind, a label, maybe a box -- and this fills
 * the rest in with the defaults the toolbar uses, lays out whatever arrived
 * without coordinates, and pins each connector to the edge of the shape it
 * names, facing the shape at its other end.
 *
 * Here are the kinds and the words they are written in; each part of the work
 * is in Items/: filling items in from a client's list (FillsItems), the full
 * item a kind starts as (StartsBlank), pencil ink and paths (DrawsInk), what
 * an item does in Play (ActsInPlay), the short form read back (WritesSpecs),
 * changes by item (ChangesItems), and what is wrong with a list (ChecksSpecs).
 */
class BoardItems
{
    use ActsInPlay;
    use ChangesItems;
    use ChecksSpecs;
    use DrawsInk;
    use FillsItems;
    use StartsBlank;
    use WritesSpecs;

    public const CONNECTOR = 'arrow';

    /** A part of a circuit, drawn from the symbol library (Symbols). */
    public const SYMBOL = 'symbol';

    /**
     * How an item is painted beyond its colours, each a number kept only when
     * said: rounded corners, how see-through, which way a gradient runs, the
     * point of a picture kept in view, and the moment of a video shown still.
     */
    public const LOOKS = [
        'radius', 'opacity', 'gradientAngle', 'focusX', 'focusY', 'posterAt',
        'fillOpacity', 'strokeOpacity', 'strokeAngle',
        'shadowBlur', 'shadowX', 'shadowY', 'shadowOpacity', 'glowSize', 'blur', 'letterSpacing',
        // Words bent along an arc, which way they fade, and the item leaning (#208)
        'curve', 'colorAngle', 'slant',
    ];

    /**
     * The same, in words: a second colour a fill or a line fades to, which
     * way a fade runs, a shadow's and a glow's colours, how it mixes with
     * what is under it, a second colour for its words, a video's poster,
     * and a frame's notes and part of the deck.
     */
    public const WORDS = ['gradient', 'gradientType', 'strokeGradient', 'shadowColor', 'glow', 'blend', 'colorTo', 'poster', 'notes', 'section'];

    /** Fades through more colours than two: each stop where it falls, 0 to 1. */
    public const STOPS = ['gradientStops', 'strokeStops', 'colorStops'];

    /**
     * What is said of an item yes or no, kept only when yes: as tall as its
     * words, its words in capitals, and its words leaning (#208).
     */
    public const FLAGS = ['hug', 'caps', 'italic'];

    /** How an item can mix with what is under it, as the canvas names them. */
    public const BLENDS = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'soft-light'];

    /** Kinds that can be as tall as their words: their label sits a padding in. */
    public const HUGGING = ['rect', 'sticky', 'pill', 'process'];

    /** Every kind the canvas draws by itself; the shape library adds its own (kinds()). */
    public const KINDS = [
        'frame', 'sticky', 'text', 'rect', 'pill', 'ellipse', 'triangle',
        'diamond', 'hexagon', 'star', 'cylinder', 'parallelogram', 'document',
        'process', 'cloud', 'image', 'video', 'math', self::SYMBOL, self::CONNECTOR, 'draw', self::PATH,
    ];

    /** A vector path: SVG path data, drawn scaled from its own box to the item's. */
    public const PATH = 'path';

    /** Kinds a connector may pin itself to, besides the library's shapes (connectable()). */
    public const CONNECTABLE = [
        'sticky', 'text', 'rect', 'pill', 'ellipse', 'triangle', 'diamond',
        'hexagon', 'star', 'cylinder', 'parallelogram', 'document', 'process',
        'cloud', 'image', 'video', 'math', self::SYMBOL,
    ];

    public const SIDES = BoardPins::SIDES;

    public const ROUTINGS = ['elbow', 'straight', 'curved'];

    public const LINE_STYLES = ['solid', 'dashed', 'dotted'];

    /**
     * What an end of a connector is capped with: the plain caps, the hollow
     * ones of a class diagram, and the crow's feet of a data model.
     */
    public const HEADS = [
        'none', 'arrow', 'open', 'circle', 'diamond', 'bar',
        'triangle', 'diamond_open', 'circle_open',
        'one_only', 'many', 'one_many', 'zero_one', 'zero_many',
    ];

    /**
     * Every kind the canvas can draw: its own, and each shape in the library.
     *
     * @return list<string>
     */
    public static function kinds(): array
    {
        return [...self::KINDS, ...Shapes::kinds()];
    }

    /** Whether a kind can be drawn as by hand ("sketch"). */
    public static function sketchable(string $kind): bool
    {
        return in_array($kind, self::SKETCHABLE, true) || in_array($kind, Shapes::kinds(), true);
    }

    /**
     * Every kind a connector may pin itself to.
     *
     * @return list<string>
     */
    public static function connectable(): array
    {
        return [...self::CONNECTABLE, ...Shapes::kinds()];
    }

    /** Where a label sits in whatever it is written on. */
    public const ALIGNS = ['left', 'center', 'right'];

    public const VERTICAL_ALIGNS = ['top', 'middle', 'bottom'];

    /** How a picture fills its box: stretched, whole inside it, or covering it. */
    public const FITS = ['fill', 'contain', 'cover'];

    /**
     * A label's typeface: Arial, Times New Roman or Courier New; or written
     * by hand -- Caveat, or Permanent Marker -- each with a Thai hand for the
     * letters it lacks (drawing/fonts.ts).
     */
    public const FONTS = ['sans', 'serif', 'mono', 'hand', 'marker', 'modern', 'display', 'elegant'];

    /**
     * How rough an item drawn as by hand is: 0 crisp, 1 a little unsteady,
     * 2 a lot. Kinds drawn from lines take it (sketchable()); a picture, a
     * formula, a part, words and ink do not (model/sketch.ts).
     */
    public const SKETCHES = [0, 1, 2];

    /** What fills a shape drawn by hand: its colour, lines across, or crossed. */
    public const HATCHES = ['solid', 'hachure', 'cross'];

    /** Kinds drawn by hand when asked, besides the library's shapes. */
    private const SKETCHABLE = [
        'frame', 'sticky', 'rect', 'pill', 'ellipse', 'star', 'triangle',
        'diamond', 'hexagon', 'cylinder', 'parallelogram', 'document',
        'process', 'cloud', self::PATH, self::CONNECTOR,
    ];

    /** Where an item may be kept while its screen scrolls. */
    public const FIXED = ['top', 'bottom'];

    /** The most points a pencil stroke keeps: a long scribble, not a picture. */
    public const MOST_POINTS = 4000;

    /** Coordinates are reported whole: nothing on a board needs a half pixel. */
    private static function round(mixed $number): float
    {
        return round((float) (is_numeric($number) ? $number : 0), 0);
    }
}
