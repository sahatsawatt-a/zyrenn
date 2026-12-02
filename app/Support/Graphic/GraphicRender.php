<?php

namespace App\Support\Graphic;

use App\Models\Drive\DriveFile;
use App\Models\Graphic\Graphic;
use App\Models\User;
use App\Support\Chrome\Chrome;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\URL;
use RuntimeException;

/**
 * A graphic's pages as files, drawn by a real browser as a board is
 * (BoardRender): the `chrome` service opens a page that draws them with the
 * design editor's own code and says the file back. Reached by a signed link
 * that lasts a few minutes, since the browser is signed in as nobody.
 */
final class GraphicRender
{
    public const FORMATS = ['png', 'jpg', 'pdf'];

    /** What each begins with: anything else isn't one. */
    private const BEGINS = ['png' => "\x89PNG", 'jpg' => "\xFF\xD8", 'pdf' => '%PDF-'];

    /** The longest side drawn: an A3 poster's, and what the browser's memory holds. */
    public const MOST_SIDE = 5000;

    /** How large the picture its list shows is (DesignEditor's own). */
    private const LIST_SIDE = 480;

    private const LINK_MINUTES = 5;

    private const DRAWN_MS = 120_000;

    /**
     * One page as a picture, or the pages as a PDF -- all of them, or one.
     * `$side` is the longest side in pixels, at most the design's own.
     *
     * Pictures in it are those of the space it is in, and those `$viewer`
     * may see.
     *
     * @param  'png'|'jpg'|'pdf'  $format
     * @param  string|null  $page  a page's id; null for all, in a PDF
     *
     * @throws ConnectionException when the browser can't be reached
     * @throws RuntimeException when no such file was made
     */
    public static function file(Graphic $graphic, string $format, ?string $page, int $side = self::MOST_SIDE, ?User $viewer = null): string
    {
        $url = Chrome::at(URL::temporarySignedRoute(
            'graphics.render',
            now()->addMinutes(self::LINK_MINUTES),
            array_filter(['graphic' => $graphic, 'format' => $format, 'page' => $page, 'side' => $side, 'viewer' => $viewer?->id]),
            absolute: false,
        ));

        $response = Chrome::post('/run', ['url' => $url, 'timeout' => self::DRAWN_MS], (int) ceil(self::DRAWN_MS / 1000) + 15);
        $said = json_decode((string) $response->json('result', ''), true);
        $file = is_array($said) ? ($said['file'] ?? null) : null;

        if (! is_string($file)) {
            throw new RuntimeException('The design page made no '.strtoupper($format).': '.(is_array($said) ? (string) ($said['error'] ?? 'nothing said') : 'nothing said'));
        }

        $bytes = base64_decode(substr($file, (int) strpos($file, ',') + 1), true);

        if ($bytes === false || ! str_starts_with($bytes, self::BEGINS[$format])) {
            throw new RuntimeException('The design page answered something that is not a '.strtoupper($format));
        }

        return $bytes;
    }

    /** The picture of its first page its list shows. */
    public static function listPicture(Graphic $graphic, ?User $viewer = null): string
    {
        return self::file($graphic, 'jpg', (string) $graphic->pages[0]['id'], self::LIST_SIDE, $viewer);
    }

    /**
     * Pages with each Drive picture behind a signed link of its own: one kept
     * where the graphic is, or that `$viewer` may see. Any other stays as it
     * is, and can't be loaded.
     *
     * @param  list<array<string, mixed>>  $pages
     * @return list<array<string, mixed>>
     */
    public static function signed(Graphic $graphic, array $pages, ?User $viewer): array
    {
        $refs = [];
        array_walk_recursive($pages, function ($value) use (&$refs) {
            if (is_string($value) && str_starts_with($value, '/drive/files/')) {
                $refs[] = basename($value);
            }
        });

        $kept = $graphic->owner()->driveFiles()->whereIn('ref_id', $refs)->pluck('ref_id');
        $seen = $viewer === null ? collect() : DriveFile::query()->whereIn('ref_id', $refs)->get()
            ->filter(fn (DriveFile $file) => Gate::forUser($viewer)->allows('view', $file))->pluck('ref_id');
        $links = $kept->merge($seen)->unique()->mapWithKeys(fn (string $ref) => ["/drive/files/{$ref}" => URL::temporarySignedRoute(
            'drive.files.signed',
            now()->addMinutes(self::LINK_MINUTES),
            ['file' => $ref],
            absolute: false,
        )])->all();

        // Only where a picture goes: words that happen to be an address stay words
        $at = function (array $one, array $fields) use ($links) {
            foreach ($fields as $field) {
                if (isset($one[$field], $links[$one[$field]])) {
                    $one[$field] = $links[$one[$field]];
                }
            }

            return $one;
        };

        return array_map(fn (array $page) => [
            ...$page,
            'background' => $at($page['background'], ['photo']),
            'layers' => [
                ...$at($page['layers'], ['photoMask']),
                'items' => array_map(fn (array $layer) => $at($layer, ['src', 'mask']), $page['layers']['items']),
            ],
        ], $pages);
    }
}
