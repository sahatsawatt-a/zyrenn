<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Support\Board\BoardItems;
use App\Support\Dashboard\Previews;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Presentations: slides to show, each kept as a board and drawn on as one, with
 * the tools for slides and not the rest (features/boards/kinds).
 */
class PresentationController extends Controller
{
    use ActsForOwner;

    public function index(Request $request): Response
    {
        $presentations = $this->owner($request)->presentations()->with('editor:id,name')->latest('updated_at')->get();
        /** @var Collection<int, array{kind: string, ref_id: string}> $glimpses */
        $glimpses = $presentations->map(fn (Board $board) => ['kind' => 'board', 'ref_id' => $board->ref_id])->toBase();

        return Inertia::render('presentations/Index', [
            'presentations' => $presentations->map(fn (Board $board) => [
                'ref_id' => $board->ref_id,
                'title' => $board->title,
                'slides' => count(array_filter(
                    (array) ($board->content['items'] ?? []),
                    fn ($item) => is_array($item) && ($item['kind'] ?? null) === 'frame',
                )),
                'updated_at' => $board->updated_at,
                'edited_by' => $board->getRelationValue('editor')?->getAttribute('name'),
            ])->values(),
            'previews' => Previews::of($glimpses),
        ]);
    }

    /** A new one, its first slide ready, opened to be written. */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');
        $valid = $request->validate(['title' => ['nullable', 'string', 'max:255']]);

        $board = (new Board)->ownedBy($owner, $request->user());
        $board->title = trim((string) ($valid['title'] ?? '')) ?: 'Untitled presentation';
        $board->kind = Board::PRESENTATION;
        $board->content = ['items' => [self::firstSlide()]];
        $board->save();

        return to_route('presentations.show', $board);
    }

    public function show(Board $board): Response
    {
        Gate::authorize('view', $board);
        abort_unless($board->isPresentation(), 404);

        return BoardController::page($board);
    }

    /**
     * A whiteboard made a presentation, or back. What is on it stays as it is;
     * only the tools it offers and where it is listed change. The other kinds
     * are drawn to their own measure and can't become these.
     */
    public function change(Request $request, Board $board): RedirectResponse
    {
        Gate::authorize('update', $board);
        abort_unless($board->kind === Board::BOARD || $board->isPresentation(), 404);

        $valid = $request->validate(['kind' => ['required', 'in:'.Board::BOARD.','.Board::PRESENTATION]]);

        $board->forceFill(['kind' => $valid['kind']])->save();

        return to_route($board->isPresentation() ? 'presentations.show' : 'boards.show', $board);
    }

    /** @return array<string, mixed> */
    public static function firstSlide(): array
    {
        return [
            'id' => 'slide1', 'kind' => 'frame', 'x' => 0, 'y' => 0, 'width' => 960, 'height' => 540,
            'text' => 'Slide 1',
            ...BoardItems::PLAIN,
            'stroke' => '#d6d3d1', 'align' => 'left', 'verticalAlign' => 'top',
        ];
    }
}
