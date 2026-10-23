<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Laser CAD (#97): parts drawn to the millimetre, to be cut from a sheet.
 * Each is kept as a board -- drawn and edited as one, live with everyone,
 * its sheet a locked frame -- at ten board units to the millimetre; the page
 * draws it as a drawing to cut rather than slides to present.
 */
class CadController extends Controller
{
    use ActsForOwner;

    /** Ten board units make a millimetre: as features/cad/context.ts says. */
    public const UNITS_PER_MM = 10;

    /** The sheet's frame, as every CAD board's starts. */
    public const SHEET = 'sheet';

    public function index(Request $request): Response
    {
        $owner = $this->owner($request);

        return Inertia::render('cad/Index', [
            'drawings' => $owner->cads()->with('editor:id,name')->latest('updated_at')->get()
                ->map(fn (Board $board) => [
                    'ref_id' => $board->ref_id,
                    'title' => $board->title,
                    'sheet' => $board->cad ?? Board::CAD_DEFAULTS,
                    // The sheet is not a part
                    'parts' => max(0, $board->itemCount() - 1),
                    'updated_at' => $board->updated_at,
                    'edited_by' => $board->getRelationValue('editor')?->getAttribute('name'),
                ])->values(),
        ]);
    }

    /**
     * A new drawing on a sheet of the size given, opened to be drawn on.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $sheet = $request->validate([
            'title' => ['nullable', 'string', 'max:255'],
            ...self::sheetRules('required'),
        ]);

        $board = (new Board)->ownedBy($owner, $request->user());
        $board->title = trim((string) ($sheet['title'] ?? '')) ?: 'Untitled drawing';
        $board->kind = Board::CAD;
        $board->cad = self::settings([...Board::CAD_DEFAULTS, ...$sheet]);
        $board->content = ['items' => [self::sheet($board->cad)]];
        $board->save();

        return to_route('cad.show', $board);
    }

    /**
     * It, to draw on: the board page, drawn as a drawing to cut.
     */
    public function show(Board $board): Response
    {
        Gate::authorize('view', $board);
        abort_unless($board->isCad(), 404);

        return BoardController::page($board);
    }

    /**
     * Its sheet changed: its size, thickness, material or the kerf. The page
     * resizes the sheet's frame itself, live with everyone drawing.
     */
    public function update(Request $request, Board $board): RedirectResponse
    {
        Gate::authorize('update', $board);
        abort_unless($board->isCad(), 404);

        $changes = $request->validate(self::sheetRules('sometimes'));
        $board->cad = self::settings([...($board->cad ?? Board::CAD_DEFAULTS), ...$changes]);
        $board->save();

        return back();
    }

    /**
     * @return array<string, list<string>>
     */
    private static function sheetRules(string $presence): array
    {
        return [
            'width' => [$presence, 'numeric', 'min:10', 'max:3000'],
            'height' => [$presence, 'numeric', 'min:10', 'max:3000'],
            'thickness' => [$presence, 'numeric', 'min:0.1', 'max:50'],
            'material' => ['sometimes', 'nullable', 'string', 'max:60'],
            'kerf' => ['sometimes', 'numeric', 'min:0', 'max:2'],
        ];
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array{width: float, height: float, thickness: float, material: string, kerf: float}
     */
    private static function settings(array $values): array
    {
        return [
            'width' => (float) $values['width'],
            'height' => (float) $values['height'],
            'thickness' => (float) $values['thickness'],
            'material' => trim((string) ($values['material'] ?? '')),
            'kerf' => (float) $values['kerf'],
        ];
    }

    /**
     * The sheet a drawing is cut from, as a locked frame at its top left.
     *
     * @param  array{width: float|int, height: float|int, thickness: float|int, material: string, kerf: float|int}  $cad
     * @return array<string, mixed>
     */
    public static function sheet(array $cad): array
    {
        return [
            'id' => self::SHEET, 'kind' => 'frame', 'x' => 0, 'y' => 0,
            'width' => $cad['width'] * self::UNITS_PER_MM, 'height' => $cad['height'] * self::UNITS_PER_MM,
            'text' => trim("Sheet {$cad['width']} × {$cad['height']} mm, {$cad['thickness']} mm {$cad['material']}"),
            'fill' => '#ffffff', 'stroke' => '#d6d3d1', 'locked' => true,
            'to' => null, 'fit' => 'fill', 'src' => '', 'from' => null, 'rich' => false, 'align' => 'left',
            'hidden' => false, 'points' => [], 'endHead' => 'arrow', 'padding' => 12,
            'routing' => 'elbow', 'fontSize' => 16, 'headSize' => 10, 'rotation' => 0, 'lineStyle' => 'solid',
            'lineWidth' => 2, 'pdfHidden' => false, 'startHead' => 'none', 'fontFamily' => 'sans', 'verticalAlign' => 'top',
            'symbol' => '', 'on' => false,
        ];
    }
}
