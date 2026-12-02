<?php

namespace App\Support\Board;

use App\Models\Drive\DriveFile;
use App\Models\Owner;
use Illuminate\Support\Facades\URL;

/**
 * Fonts of one's own on a board (#211): the font files in the Drive of the
 * space a board is in -- a person's own, or a project's -- offered in its
 * font picker beside the board's typefaces, and written on items as
 * `font:<ref_id>`. The renderer, signed in as nobody, gets each by a signed
 * link, as it gets pictures.
 */
class BoardFonts
{
    /** The kinds of font file a page can draw in. */
    public const EXTENSIONS = ['ttf', 'otf', 'woff', 'woff2'];

    /** How a font of one's own is written on an item. */
    public const PATTERN = '/^font:[A-Za-z0-9]{6,32}$/';

    /** The most fonts a space offers, newest first: more is a mistake. */
    private const MOST = 100;

    /** How long a signed link to a font lasts, for the renderer. */
    private const LINK_MINUTES = 5;

    /**
     * The space's fonts, by name: each its ref_id, a name for people, and
     * where to fetch it -- its Drive address, or with `$signed` one the
     * renderer may follow.
     *
     * @return list<array{ref_id: string, name: string, url: string}>
     */
    public static function of(Owner $owner, bool $signed = false): array
    {
        return array_values($owner->driveFiles()
            ->whereIn('ext', self::EXTENSIONS)
            ->latest('id')
            ->limit(self::MOST)
            ->get(['id', 'ref_id', 'name', 'ext'])
            ->map(fn (DriveFile $file) => [
                'ref_id' => $file->ref_id,
                'name' => self::nameOf($file->name),
                'url' => $signed
                    ? URL::temporarySignedRoute('drive.files.signed', now()->addMinutes(self::LINK_MINUTES), ['file' => $file->ref_id], absolute: false)
                    : $file->url(),
            ])
            ->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)
            ->all());
    }

    /** "Montserrat-Bold.ttf" as "Montserrat Bold", as the picker shows it. */
    public static function nameOf(string $fileName): string
    {
        $name = (string) preg_replace('/\.(ttf|otf|woff2?)$/i', '', $fileName);
        $name = (string) preg_replace('/[-_]+/', ' ', $name);
        $name = (string) preg_replace('/([a-z])([A-Z])/', '$1 $2', $name);

        return trim($name) ?: 'Font';
    }
}
