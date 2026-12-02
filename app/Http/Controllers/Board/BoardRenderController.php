<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Support\Board\BoardFonts;
use App\Support\Board\BoardParts;
use App\Support\Board\BoardRender;
use App\Support\Board\Deck;
use App\Support\Live\Collab;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use RuntimeException;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class BoardRenderController extends Controller
{
    /**
     * The board drawn for the renderer (BoardRender), with nothing round it:
     * one frame or everything as a picture, or every frame a page. Reached
     * only by a signed link, which is the renderer's whole permission.
     */
    public function page(Request $request, Board $board): InertiaResponse
    {
        $validated = $request->validate([
            'mode' => ['required', Rule::in(['picture', 'pages', 'export'])],
            'frame' => ['nullable', 'string', 'max:64'],
            // An export (#207): which file, nothing behind it, and its size
            'format' => ['nullable', Rule::in(['svg', 'png'])],
            'clear' => ['nullable', 'boolean'],
            'width' => ['nullable', 'integer', 'min:1', 'max:4000'],
            'height' => ['nullable', 'integer', 'min:1', 'max:4000'],
            'outline' => ['nullable', 'boolean'],
        ]);

        $items = BoardRender::itemsForPage($board);

        return Inertia::render('boards/Render', [
            'items' => $items,
            'mode' => $validated['mode'],
            'frame' => $validated['frame'] ?? null,
            // A page for each frame the PDF keeps
            'frames' => BoardRender::pages($items),
            // What the deck writes on every slide
            'deck' => Deck::of($board->content),
            'title' => $board->title,
            'format' => $validated['format'] ?? null,
            'clear' => (bool) ($validated['clear'] ?? false),
            'width' => isset($validated['width']) ? (int) $validated['width'] : null,
            'height' => isset($validated['height']) ? (int) $validated['height'] : null,
            'outline' => (bool) ($validated['outline'] ?? false),
            // Its space's fonts, by links the renderer may follow (#211)
            'fonts' => BoardFonts::of($board->owner(), signed: true),
        ]);
    }

    /**
     * The board as a PDF download: a page for each frame not kept out of it.
     */
    public function pdf(Board $board): Response|JsonResponse
    {
        return $this->send($board, 'pdf', fn () => BoardRender::pdf($board));
    }

    /**
     * A PNG download of one frame, named by id or title -- or, with none
     * asked for, of the whole board. With "clear", nothing is behind what
     * is drawn: no frame fill and no page (#207).
     */
    public function png(Request $request, Board $board): Response|JsonResponse
    {
        $asked = $request->validate([
            'frame' => ['nullable', 'string', 'max:255'],
            // Pixels across: the usual 1600, or another of the sizes offered
            'width' => ['nullable', 'integer', Rule::in(BoardRender::PICTURE_WIDTHS)],
            'clear' => ['nullable', 'boolean'],
        ]);
        $wide = (int) ($asked['width'] ?? BoardRender::PICTURE_WIDTH);
        $clear = (bool) ($asked['clear'] ?? false);

        return $this->send($board, 'png', fn () => $this->drawn($board, $asked['frame'] ?? null, fn (?array $frame) => $clear
            ? BoardRender::file($board, $frame, 'png', true, $wide)
            : BoardRender::png($board, $frame, $wide)));
    }

    /**
     * An SVG download of one frame, named by id or title, or of the whole
     * board: shapes, lines, words and pictures as vectors, its typefaces
     * carried in it. With "clear", frames come without their fill (#207).
     */
    public function svg(Request $request, Board $board): Response|JsonResponse
    {
        $asked = $request->validate([
            'frame' => ['nullable', 'string', 'max:255'],
            'clear' => ['nullable', 'boolean'],
            // Words as their letters' outlines, needing no font (#210)
            'outline' => ['nullable', 'boolean'],
        ]);
        $clear = (bool) ($asked['clear'] ?? false);
        $outline = (bool) ($asked['outline'] ?? false);

        return $this->send($board, 'svg', fn () => $this->drawn($board, $asked['frame'] ?? null, fn (?array $frame) => BoardRender::file($board, $frame, 'svg', $clear, outline: $outline)));
    }

    /**
     * One frame drawn, found by id or title, and its title for the file's
     * name -- or, with none named, the whole board.
     *
     * @param  callable(array<string, mixed>|null): string  $draw
     * @return array{string, string|null}
     */
    private function drawn(Board $board, ?string $named, callable $draw): array
    {
        if ($named === null) {
            return [$draw(null), null];
        }

        $frame = BoardParts::frame($board->content['items'] ?? [], $named);

        abort_if($frame === null, 404, __('This board has no frame “:frame”.', ['frame' => $named]));

        return [$draw($frame), trim((string) ($frame['text'] ?? '')) ?: null];
    }

    /**
     * @param  callable(): (string|array{string, string|null})  $render  the bytes, or
     *                                                                   the bytes and what to add to the name
     */
    private function send(Board $board, string $type, callable $render): Response|JsonResponse
    {
        Gate::authorize('view', $board);

        // What everyone with it open has drawn, not what was last saved
        Collab::flush($board);
        $board->refresh();

        try {
            [$bytes, $part] = (array) $render() + [1 => null];
        } catch (HttpExceptionInterface $e) {
            // Asked for something that isn't there: not the renderer's fault
            throw $e;
        } catch (ConnectionException|RuntimeException $e) {
            report($e);

            return response()->json([
                'message' => __('Couldn’t draw this board as :type. Try again in a moment.', ['type' => ($type === 'svg' ? 'an ' : 'a ').strtoupper($type)]),
            ], 502);
        }

        // A title like "Q3/Q4 plan" is fine as a title and not as a filename
        $title = (trim($board->title) ?: 'Untitled board').($part !== null ? " - {$part}" : '');
        $name = str_replace(['/', '\\'], '-', $title).".{$type}";

        return response($bytes, 200, [
            'Content-Type' => match ($type) {
                'pdf' => 'application/pdf',
                'svg' => 'image/svg+xml',
                default => 'image/png',
            },
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $name,
                (Str::slug($title) ?: 'board').".{$type}",
            ),
            'Cache-Control' => 'private, no-store',
        ]);
    }
}
