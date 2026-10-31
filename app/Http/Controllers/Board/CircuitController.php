<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Concerns\TakesBoardItems;
use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Support\Board\Symbols;
use App\Support\Dashboard\Previews;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Circuits (#105): breadboards wired and run -- parts drawn as they look,
 * jumpers between their holes, an Arduino and its sketch. Each is kept as a
 * board -- drawn and edited as one, live with everyone -- but lives in its
 * own app, so it can grow what a plain board has no use for.
 */
class CircuitController extends Controller
{
    use ActsForOwner;
    use TakesBoardItems;

    /** What a new circuit may start with: an Uno beside a breadboard, a breadboard alone, or nothing. */
    public const STARTS = ['uno', 'breadboard', 'empty'];

    public function index(Request $request): Response
    {
        $owner = $this->owner($request);

        $circuits = $owner->circuits()->with('editor:id,name')->latest('updated_at')->get();
        /** @var Collection<int, array{kind: string, ref_id: string}> $glimpses */
        $glimpses = $circuits->map(fn (Board $board) => ['kind' => 'board', 'ref_id' => $board->ref_id])->toBase();

        return Inertia::render('circuits/Index', [
            'circuits' => $circuits->map(fn (Board $board) => [
                'ref_id' => $board->ref_id,
                'title' => $board->title,
                // Its parts, the breadboard among them: not the bench or the wires
                'parts' => count(array_filter((array) ($board->content['items'] ?? []), fn ($item) => is_array($item) && ($item['kind'] ?? null) === 'symbol')),
                'updated_at' => $board->updated_at,
                'edited_by' => $board->getRelationValue('editor')?->getAttribute('name'),
            ])->values(),
            // A picture of each, as its board looks
            'previews' => Previews::of($glimpses),
        ]);
    }

    /**
     * A new circuit, with what it starts with on it, opened to be wired --
     * or with the items given: a diagram already built on a breadboard
     * (features/circuits/fromDiagram.ts), as an MCP client would send them.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $valid = $request->validate([
            'title' => ['nullable', 'string', 'max:255'],
            'start' => ['sometimes', Rule::in(self::STARTS)],
            ...self::itemRules(),
        ]);
        $items = isset($valid['items']) ? self::givenItems($request) : self::start($valid['start'] ?? 'empty');

        $board = (new Board)->ownedBy($owner, $request->user());
        $board->title = trim((string) ($valid['title'] ?? '')) ?: 'Untitled circuit';
        $board->kind = Board::CIRCUIT;
        $board->content = ['items' => $items];
        $board->save();

        return to_route('circuits.show', $board);
    }

    /**
     * It, to wire: the board page, drawn as a circuit.
     */
    public function show(Board $board): Response
    {
        Gate::authorize('view', $board);
        abort_unless($board->isCircuit(), 404);

        return BoardController::page($board);
    }

    /**
     * What a new circuit starts with: an Uno with a half breadboard to its
     * right, the breadboard alone, or nothing.
     *
     * @return list<array<string, mixed>>
     */
    public static function start(string $start): array
    {
        $parts = match ($start) {
            'uno' => [self::part('uno', 'bb_uno', 'U1', 0), self::part('bb', 'bb_half', 'Breadboard (half)', 700)],
            'breadboard' => [self::part('bb', 'bb_half', 'Breadboard (half)', 0)],
            default => [],
        };

        return $parts === [] ? [] : [self::bench($parts), ...$parts];
    }

    /**
     * A white bench under the parts, as features/circuits/fromDiagram.ts lays
     * one: it keeps black wires seen on a dark board, and moved it takes the
     * circuit along.
     *
     * @param  list<array<string, mixed>>  $parts
     * @return array<string, mixed>
     */
    private static function bench(array $parts): array
    {
        [$left, $top, $right, $bottom] = [INF, INF, -INF, -INF];

        foreach ($parts as $part) {
            $x = (float) $part['x'];
            $y = (float) $part['y'];
            $left = min($left, $x - 60);
            $top = min($top, $y - 80);
            $right = max($right, $x + (float) $part['width'] + 60);
            $bottom = max($bottom, $y + (float) $part['height'] + 60);
        }

        return [
            'id' => 'bench', 'kind' => 'frame', 'x' => $left, 'y' => $top,
            'width' => $right - $left, 'height' => $bottom - $top, 'text' => 'Bench',
            'fill' => '#ffffff', 'stroke' => '#e2e8f0', 'locked' => false,
            'to' => null, 'fit' => 'fill', 'src' => '', 'from' => null, 'rich' => false, 'align' => 'center',
            'hidden' => false, 'points' => [], 'endHead' => 'arrow', 'padding' => 12,
            'routing' => 'elbow', 'fontSize' => 16, 'headSize' => 10, 'rotation' => 0, 'lineStyle' => 'solid',
            'lineWidth' => 2, 'pdfHidden' => false, 'startHead' => 'none', 'fontFamily' => 'sans', 'verticalAlign' => 'middle',
            'symbol' => '', 'on' => false,
        ];
    }

    /**
     * A part from the breadboard library, at its own size, along the top.
     *
     * @return array<string, mixed>
     */
    private static function part(string $id, string $symbol, string $text, int $x): array
    {
        $part = Symbols::all()[$symbol];

        return [
            'id' => $id, 'kind' => 'symbol', 'symbol' => $symbol, 'x' => $x, 'y' => 0,
            'width' => $part['width'], 'height' => $part['height'], 'text' => $text,
            'fill' => 'transparent', 'stroke' => '#0f172a', 'locked' => false,
            'to' => null, 'fit' => 'fill', 'src' => '', 'from' => null, 'rich' => false, 'align' => 'center',
            'hidden' => false, 'points' => [], 'endHead' => 'arrow', 'padding' => 0,
            'routing' => 'elbow', 'fontSize' => 13, 'headSize' => 10, 'rotation' => 0, 'lineStyle' => 'solid',
            'lineWidth' => 2, 'pdfHidden' => false, 'startHead' => 'none', 'fontFamily' => 'sans', 'verticalAlign' => 'middle',
            'on' => false,
        ];
    }
}
