<?php

namespace App\Support\Note;

use App\Models\Note\Note;
use App\Support\Chrome\Chrome;
use RuntimeException;

/**
 * A note as a PDF, printed by a real browser looking at the real note page.
 *
 * Nothing re-renders the note: the `chrome` service (docker/chrome) opens the
 * note's own page and prints what it drew, so diagrams, formulae and boards are
 * the real ones. It signs in as the caller, with their session cookie, rather
 * than through a route of its own -- a note is only ever shown to its owner.
 */
class NotePdf
{
    /**
     * How the note looks on paper: `simple` as it does on screen, `report` as
     * a formal document. The page is opened with ?print={style}, which the
     * layout turns into `data-print-style` on <html> for print.css to style.
     */
    public const STYLES = ['simple', 'report'];

    /** The sizes of paper it prints on, in millimetres: across, then down. */
    public const PAPERS = [
        'a4' => ['format' => 'A4', 'across' => 210, 'down' => 297],
        'a3' => ['format' => 'A3', 'across' => 297, 'down' => 420],
        'a5' => ['format' => 'A5', 'across' => 148, 'down' => 210],
        'letter' => ['format' => 'Letter', 'across' => 216, 'down' => 279],
        'legal' => ['format' => 'Legal', 'across' => 216, 'down' => 356],
    ];

    /** Margins to choose between, in millimetres at the sides; a little more at the top and bottom. */
    public const MARGINS = ['narrow' => 8, 'normal' => 14, 'wide' => 25];

    /**
     * The page: its paper, which way round, its margins, and the width the
     * printer lays it out at, kept in step with them so what measures itself
     * on screen is drawn at the size it has on paper.
     *
     * @return array{format: string, landscape: bool, margin: array{top: string, right: string, bottom: string, left: string}, width: int}
     */
    public static function page(string $paper = 'a4', bool $landscape = false, string $margin = 'normal'): array
    {
        $sheet = self::PAPERS[$paper] ?? self::PAPERS['a4'];
        $side = self::MARGINS[$margin] ?? self::MARGINS['normal'];
        $across = $landscape ? $sheet['down'] : $sheet['across'];

        return [
            'format' => $sheet['format'],
            'landscape' => $landscape,
            'margin' => ['top' => ($side + 2).'mm', 'right' => $side.'mm', 'bottom' => ($side + 2).'mm', 'left' => $side.'mm'],
            'width' => (int) round(($across - 2 * $side) * 96 / 25.4),
        ];
    }

    /**
     * Print the note to PDF bytes.
     *
     * $sessionCookie must be the cookie exactly as the browser sent it -- see
     * Chrome::sessionCookie(). $warning comes back set when the PDF came out
     * incomplete (a picture that did not load, a page still drawing), which is
     * worth telling the user but not worth refusing the export over.
     *
     * @param  array{format: string, landscape: bool, margin: array<string, string>, width: int}|null  $page  self::page(); A4 upright when left out
     * @param  array{header?: string, footer?: string, numbers?: int}  $margins  the note's own header and footer, and page numbers off (0): handed to the page it prints, which draws them in the margins
     *
     * @throws RuntimeException when what came back is not a PDF of the note
     */
    public static function bytes(Note $note, string $style, ?string $sessionCookie, ?string &$warning = null, ?array $page = null, array $margins = []): string
    {
        if (! in_array($style, self::STYLES, true)) {
            throw new RuntimeException("There is no PDF style called '{$style}'");
        }

        $response = Chrome::post('/pdf', [
            'url' => Chrome::at(route('notes.show', ['note' => $note, 'print' => $style, ...$margins], absolute: false)),
            'cookies' => Chrome::signedInAs($sessionCookie),
            ...($page ?? self::page()),
        ]);

        if (Chrome::signedOut($response->header('X-Pdf-Final-Url'))) {
            throw new RuntimeException('The PDF printer was sent to the sign-in page: the session did not carry over');
        }

        $body = $response->body();

        if (! str_starts_with($body, '%PDF-')) {
            throw new RuntimeException('The PDF printer answered '.strlen($body).' bytes that are not a PDF');
        }

        $broken = (int) $response->header('X-Pdf-Broken');

        $warning = match (true) {
            $response->header('X-Pdf-Painted') === '0' => 'The note was still drawing when it printed, so something may be missing.',
            $broken === 1 => 'One picture did not load and is blank in the PDF.',
            $broken > 1 => "{$broken} pictures did not load and are blank in the PDF.",
            default => null,
        };

        return $body;
    }
}
