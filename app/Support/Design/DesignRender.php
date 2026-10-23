<?php

namespace App\Support\Design;

use App\Models\Design\Design;
use App\Models\User;
use App\Support\Chrome\Chrome;
use Illuminate\Support\Facades\URL;
use RuntimeException;

/**
 * A design as a picture, drawn by a real browser, as a board is
 * (BoardRender): the `chrome` service opens a page that builds the design
 * and pictures it with the page's own 3D, then screenshots that. Reached by
 * a signed link that lasts a few minutes, since the browser is signed in as
 * nobody -- an MCP client has no session to lend.
 */
class DesignRender
{
    /** The pictures there can be: as first seen in 3D, or a sheet of sides. */
    public const VIEWS = ['3d', 'four', 'six'];

    /** The picture a list shows of it: as first seen, framed close. */
    public const LIST = 'list';

    /** How long the signed link the browser follows stays good. */
    private const LINK_MINUTES = 5;

    /**
     * A PNG of the design: one view in 3D, 4 views (front, right, top, 3D)
     * or every side and 3D.
     *
     * The designs it uses whole are those `$viewer` may see; for nobody,
     * those kept where it is.
     *
     * @param  '3d'|'four'|'six'|'list'  $views
     *
     * @throws RuntimeException when what came back is not a picture
     */
    public static function png(Design $design, string $views = 'four', ?User $viewer = null): string
    {
        [$width, $height] = self::size($views);

        $response = Chrome::post('/png', [
            'url' => Chrome::at(URL::temporarySignedRoute(
                'designs.render',
                now()->addMinutes(self::LINK_MINUTES),
                ['design' => $design, 'views' => $views, ...($viewer ? ['viewer' => $viewer->id] : [])],
                absolute: false,
            )),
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
     * The picture a list shows of it, as the page keeps one: a PNG data URL.
     *
     * @throws RuntimeException when what came back is not a picture
     */
    public static function listPicture(Design $design, ?User $viewer = null): string
    {
        return 'data:image/png;base64,'.base64_encode(self::png($design, self::LIST, $viewer));
    }

    /**
     * How big the picture comes out, as the render page lays it out:
     * pictures 1024, 512 or 400 across, one, two or three to a row.
     *
     * @return array{int, int}
     */
    public static function size(string $views): array
    {
        return match ($views) {
            '3d' => [1024, 1024],
            'six' => [1200, 1200],
            self::LIST => [480, 360],
            default => [1024, 1024],
        };
    }
}
