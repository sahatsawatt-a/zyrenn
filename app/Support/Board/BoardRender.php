<?php

namespace App\Support\Board;

use App\Models\Board\Board;
use App\Support\Chrome\Chrome;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\URL;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * A board as a picture or a PDF, drawn by a real browser.
 *
 * As with a note's PDF (NotePdf), nothing draws the board a second time: the
 * `chrome` service (docker/chrome) opens a page that shows the board with the
 * canvas's own components, and screenshots or prints it. That page needs no
 * session -- an MCP client has none to lend -- so it is reached by a signed
 * link that lasts a few minutes, and so is every Drive picture on it.
 */
class BoardRender
{
    /** How wide a picture of a board comes out, in pixels. */
    public const PICTURE_WIDTH = 1600;

    /** The widths a picture can be asked for: small, the usual, large and largest. */
    public const PICTURE_WIDTHS = [800, 1600, 2400, 3200];

    /** The most the renderer draws either way. */
    private const MOST_PIXELS = 4000;

    /** How wide a PDF page is: 13.33 inches, a widescreen slide. */
    public const PAGE_WIDTH = 1280;

    /** How long the signed links the browser follows stay good. */
    private const LINK_MINUTES = 5;

    /** How long the page may take to draw a board out as a file, in ms. */
    private const EXPORT_MS = 60_000;

    /**
     * A PNG of one frame, or of the whole board.
     *
     * @param  array<string, mixed>|null  $frame  the frame item, or null for everything
     * @param  int  $wide  how many pixels across; a tall picture is made narrower
     *                     so that its height stays within what the renderer draws
     *
     * @throws RuntimeException when what came back is not a picture
     */
    public static function png(Board $board, ?array $frame = null, int $wide = self::PICTURE_WIDTH): string
    {
        [$width, $height] = self::size($board, $frame, $wide);

        if ($height > self::MOST_PIXELS) {
            [$width, $height] = self::size($board, $frame, (int) floor($wide * self::MOST_PIXELS / $height));
        }

        $response = Chrome::post('/png', [
            'url' => self::url($board, 'picture', $frame),
            'width' => $width,
            'height' => $height,
        ]);

        $body = $response->body();

        if (! str_starts_with($body, "\x89PNG")) {
            throw new RuntimeException('The renderer answered '.strlen($body).' bytes that are not a PNG');
        }

        return $body;
    }

    /**
     * A file drawn by the page itself (#207): an SVG of one frame or of the
     * whole board, or a PNG with nothing behind it -- frames without their
     * fill and no page under them. The browser opens the board, the page
     * makes the file from its own drawing and says it back (Chrome's /run).
     *
     * @param  array<string, mixed>|null  $frame  the frame item, or null for everything
     * @param  'svg'|'png'  $format
     * @param  bool  $clear  nothing behind what is drawn
     * @param  bool  $outline  an SVG's words as their letters' outlines (#210)
     *
     * @throws ConnectionException when the browser can't be reached
     * @throws RuntimeException when the page made no such file
     */
    public static function file(Board $board, ?array $frame, string $format, bool $clear, int $wide = self::PICTURE_WIDTH, bool $outline = false): string
    {
        [$width, $height] = self::size($board, $frame, $wide);

        if ($height > self::MOST_PIXELS) {
            [$width, $height] = self::size($board, $frame, (int) floor($wide * self::MOST_PIXELS / $height));
        }

        $url = Chrome::at(URL::temporarySignedRoute(
            'boards.render',
            now()->addMinutes(self::LINK_MINUTES),
            array_filter([
                'board' => $board,
                'mode' => 'export',
                'frame' => $frame['id'] ?? null,
                'format' => $format,
                'clear' => $clear ? 1 : null,
                'outline' => $outline ? 1 : null,
                // The page lays itself out at this size, whatever the window
                'width' => $width,
                'height' => $height,
            ]),
            absolute: false,
        ));

        $response = Chrome::post('/run', [
            'url' => $url,
            'timeout' => self::EXPORT_MS,
        ], (int) ceil(self::EXPORT_MS / 1000) + 15);

        $said = json_decode((string) $response->json('result', ''), true);
        $file = is_array($said) ? ($said['file'] ?? null) : null;

        if (! is_string($file)) {
            throw new RuntimeException('The board page made no '.strtoupper($format).': '.(is_array($said) ? (string) ($said['error'] ?? 'nothing said') : 'nothing said'));
        }

        if ($format === 'svg') {
            if (! str_contains(substr($file, 0, 200), '<svg')) {
                throw new RuntimeException('The board page answered something that is not an SVG');
            }

            return $file;
        }

        $bytes = base64_decode((string) preg_replace('#^data:image/png;base64,#', '', $file), true);

        if ($bytes === false || ! str_starts_with($bytes, "\x89PNG")) {
            throw new RuntimeException('The board page answered something that is not a PNG');
        }

        return $bytes;
    }

    /**
     * A PDF of the board: a page for each frame, in the order they are
     * presented, leaving out any frame kept out of the PDF -- or, with no
     * frames, one page of everything.
     *
     * @throws HttpException when every frame is kept out of the PDF
     * @throws RuntimeException when what came back is not a PDF
     */
    public static function pdf(Board $board): string
    {
        $items = self::items($board);
        $pages = self::pages($items);

        abort_if(
            $pages === [] && BoardParts::frames($items) !== [],
            422,
            __('Every frame on this board is left out of the PDF.'),
        );

        $frame = $pages ? BoardParts::frame($items, $pages[0]) : null;
        [$width, $height] = self::size($board, $frame, self::PAGE_WIDTH);

        $response = Chrome::post('/pdf', [
            'url' => self::url($board, 'pages', null),
            'width' => $width,
            'height' => $height,
            'pageSize' => ['width' => "{$width}px", 'height' => "{$height}px"],
        ]);

        $body = $response->body();

        if (! str_starts_with($body, '%PDF-')) {
            throw new RuntimeException('The PDF printer answered '.strlen($body).' bytes that are not a PDF');
        }

        return $body;
    }

    /**
     * The frames the PDF has a page for, by id: every one not kept out of it.
     *
     * @param  list<array<string, mixed>>  $items
     * @return list<string>
     */
    public static function pages(array $items): array
    {
        $printed = array_filter($items, fn (array $item) => ($item['kind'] ?? '') === 'frame' && ($item['pdfHidden'] ?? false) !== true);

        return array_values(array_map(fn (array $frame) => (string) $frame['id'], $printed));
    }

    /**
     * The board's items as the render page draws them, each Drive file
     * behind a picture or a video given a signed link of its own: the browser
     * that draws them is signed in as nobody.
     *
     * @return list<array<string, mixed>>
     */
    public static function itemsForPage(Board $board): array
    {
        return array_map(function (array $item) {
            if (preg_match('#^/drive/files/([A-Za-z0-9]+)$#', (string) ($item['src'] ?? ''), $file)) {
                $item['src'] = URL::temporarySignedRoute(
                    'drive.files.signed',
                    now()->addMinutes(self::LINK_MINUTES),
                    ['file' => $file[1]],
                    absolute: false,
                );
            }

            return $item;
        }, self::items($board));
    }

    /**
     * How big the picture or page is: the given width, and the height that
     * keeps the frame's shape -- or the whole board's, held to something a
     * page or a screen can show.
     *
     * @param  array<string, mixed>|null  $frame
     * @return array{int, int}
     */
    public static function size(Board $board, ?array $frame, int $width): array
    {
        $box = $frame ?? self::bounds(self::items($board));
        $shape = $box ? max(0.25, min(2.0, (float) $box['height'] / max(1.0, (float) $box['width']))) : 9 / 16;

        return [$width, (int) round($width * $shape)];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private static function items(Board $board): array
    {
        return array_values(array_filter($board->content['items'] ?? [], 'is_array'));
    }

    /**
     * What everything but the connectors covers.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array{width: float, height: float}|null
     */
    private static function bounds(array $items): ?array
    {
        $boxes = array_filter($items, fn (array $item) => ($item['kind'] ?? '') !== BoardItems::CONNECTOR && ! ($item['hidden'] ?? false));

        if ($boxes === []) {
            return null;
        }

        $left = min(array_map(fn (array $item) => (float) $item['x'], $boxes));
        $top = min(array_map(fn (array $item) => (float) $item['y'], $boxes));
        $right = max(array_map(fn (array $item) => (float) $item['x'] + (float) $item['width'], $boxes));
        $bottom = max(array_map(fn (array $item) => (float) $item['y'] + (float) $item['height'], $boxes));

        // Room for the titles written above frames, as the page leaves it (BoardView)
        $titles = array_filter($items, fn (array $item) => ($item['kind'] ?? '') === 'frame') !== [] ? 34 : 0;

        return ['width' => $right - $left, 'height' => $bottom - $top + $titles];
    }

    /**
     * The render page, as the browser on the compose network reaches it.
     *
     * @param  array<string, mixed>|null  $frame
     */
    private static function url(Board $board, string $mode, ?array $frame): string
    {
        return Chrome::at(URL::temporarySignedRoute(
            'boards.render',
            now()->addMinutes(self::LINK_MINUTES),
            array_filter(['board' => $board, 'mode' => $mode, 'frame' => $frame['id'] ?? null]),
            absolute: false,
        ));
    }
}
