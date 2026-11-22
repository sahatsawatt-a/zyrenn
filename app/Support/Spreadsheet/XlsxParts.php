<?php

namespace App\Support\Spreadsheet;

use RuntimeException;
use ZipArchive;

/**
 * What an Excel file holds that PhpSpreadsheet doesn't keep when it writes
 * one, read from the file itself: carried across into the file it writes
 * (carry), or, for threaded comments, read so their words can be kept as the
 * cell's note (threads). Without this a save from the app lost them:
 *
 * - SharePoint's document properties (customXml/*) and an add-in's task pane
 *   (xl/webextensions/*), carried as they are;
 * - shapes, text boxes and connectors on a sheet, carried into its drawing
 *   (pictures and charts PhpSpreadsheet writes itself);
 * - threaded comments: their words become the cell's note (SheetEdits), as
 *   Excel shows them to a version that has no threads.
 *
 * Found by sheet name, so a sheet keeps what was its own however the parts
 * are numbered in the file written.
 */
final class XlsxParts
{
    /** Parts carried as they are, by the folder they are in. */
    private const CARRIED = ['customXml/', 'xl/webextensions/'];

    private const DRAWING_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing';

    private const DRAWING_MIME = 'application/vnd.openxmlformats-officedocument.drawing+xml';

    /** Whether a file of this extension is an Excel package these can be read from. */
    public static function handles(string $ext): bool
    {
        return in_array($ext, ['xlsx', 'xlsm', 'xltx', 'xltm'], true);
    }

    /**
     * Each sheet's threaded comments, as words: by sheet name, then cell,
     * each comment and its replies on lines of their own ("Name: words").
     *
     * @return array<string, array<string, string>>
     */
    public static function threads(string $path): array
    {
        $opened = new ZipArchive;

        if ($opened->open($path, ZipArchive::RDONLY) !== true) {
            return [];
        }

        $zip = new Package($opened);

        try {
            $people = self::people($zip);
            $found = [];

            foreach (self::sheets($zip) as $name => $part) {
                foreach (self::rels($zip, $part) as $rel) {
                    if (! str_ends_with($rel['type'], '/threadedComment')) {
                        continue;
                    }

                    $xml = self::xml($zip->get($rel['part']));

                    if ($xml === null) {
                        continue;
                    }

                    $byId = [];

                    foreach ($xml->children() as $comment) {
                        $id = (string) $comment['id'];
                        $who = $people[(string) $comment['personId']] ?? 'Someone';
                        $words = trim((string) $comment->text);
                        $parent = (string) $comment['parentId'];
                        $ref = (string) $comment['ref'];

                        if ($parent !== '' && isset($byId[$parent])) {
                            $found[$name][$byId[$parent]] .= "\n↳ {$who}: {$words}";
                        } else {
                            $byId[$id] = $ref;
                            $found[$name][$ref] = isset($found[$name][$ref]) ? $found[$name][$ref]."\n{$who}: {$words}" : "{$who}: {$words}";
                        }
                    }
                }
            }

            return $found;
        } finally {
            $opened->close();
        }
    }

    /**
     * Carries into `$into` (written by PhpSpreadsheet from `$from`) what it
     * left out. Says what was carried, and what wasn't and why.
     *
     * @return array{carried: list<string>, left: list<string>}
     */
    public static function carry(string $from, string $into): array
    {
        $old = new ZipArchive;
        $zip = new ZipArchive;

        if ($old->open($from, ZipArchive::RDONLY) !== true || $zip->open($into) !== true) {
            throw new RuntimeException('The workbook couldn’t be opened to keep what it holds.');
        }

        $carried = [];
        $left = [];
        // Changes are kept here and written once: a part read back from an
        // open ZipArchive is what it was before it was changed
        $new = new Package($zip);

        try {
            self::carryParts(new Package($old), $new, $carried);
            self::carryShapes(new Package($old), $new, $carried, $left);
            self::keepAnchors(new Package($old), $new);
            $new->write();
        } finally {
            $old->close();
            $zip->close();
        }

        return ['carried' => $carried, 'left' => $left];
    }

    /**
     * @param  list<string>  $carried
     */
    private static function carryParts(Package $old, Package $new, array &$carried): void
    {
        $copied = [];

        for ($i = 0; $i < $old->count(); $i++) {
            $name = $old->nameAt($i);

            foreach (self::CARRIED as $folder) {
                if (str_starts_with($name, $folder) && ! $new->has($name)) {
                    $new->put($name, (string) $old->get($name));
                    $copied[] = $name;
                }
            }
        }

        if ($copied === []) {
            return;
        }

        // What points at them: the package's own and the workbook's relationships
        foreach (['', 'xl/workbook.xml'] as $owner) {
            foreach (self::rels($old, $owner) as $rel) {
                if (in_array($rel['part'], $copied, true)) {
                    self::addRel($new, $owner, $rel['type'], $rel['target']);
                }
            }
        }

        foreach ($copied as $part) {
            $mime = self::overrideOf($old, $part);

            if ($mime !== null) {
                self::addOverride($new, $part, $mime);
            }
        }

        $carried[] = count($copied).' parts kept as they were ('.implode(', ', array_unique(array_map(fn ($part) => dirname($part), $copied))).')';
    }

    /**
     * Shapes, text boxes and connectors, put back into the drawing of the
     * sheet of the same name. A shape that points at something of its own
     * (a picture fill, a link) is left: what it points at isn't carried.
     *
     * @param  list<string>  $carried
     * @param  list<string>  $left
     */
    private static function carryShapes(Package $old, Package $new, array &$carried, array &$left): void
    {
        $newSheets = self::sheets($new);

        foreach (self::sheets($old) as $name => $oldSheet) {
            $oldDrawing = self::drawingOf($old, $oldSheet);

            if ($oldDrawing === null || ! isset($newSheets[$name])) {
                continue;
            }

            $oldXml = (string) $old->get($oldDrawing);
            preg_match_all('#<xdr:(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b.*?</xdr:\1>#s', $oldXml, $anchors);
            $shapes = [];
            $skipped = 0;

            foreach ($anchors[0] as $anchor) {
                if (! preg_match('#<xdr:(sp|cxnSp|grpSp)\b#', $anchor) || preg_match('#<xdr:(pic|graphicFrame)\b#', $anchor)) {
                    continue;
                }

                if (preg_match('#\br:(embed|link|id)=#', $anchor)) {
                    $skipped++;

                    continue;
                }

                $shapes[] = $anchor;
            }

            if ($skipped > 0) {
                $left[] = "{$skipped} shape".($skipped === 1 ? '' : 's')." on “{$name}” filled with a picture or linked";
            }

            if ($shapes === []) {
                continue;
            }

            $newDrawing = self::drawingOf($new, $newSheets[$name]) ?? self::newDrawing($new, $newSheets[$name], $oldXml);
            $into = (string) $new->get($newDrawing);

            // Each shape an id of its own beside the pictures written; connectors follow their ends
            preg_match_all('#<xdr:cNvPr\b[^>]*\bid="(\d+)"#', $into, $taken);
            $next = max([0, ...array_map('intval', $taken[1])]) + 1;
            $ids = [];
            $joined = implode("\n", $shapes);
            preg_match_all('#<xdr:cNvPr\b[^>]*\bid="(\d+)"#', $joined, $theirs);

            foreach (array_unique($theirs[1]) as $id) {
                $ids[$id] = (string) $next++;
            }

            $joined = (string) preg_replace_callback(
                '#(<xdr:cNvPr\b[^>]*\bid="|<a:(?:stCxn|endCxn)\b[^>]*\bid=")(\d+)"#',
                fn (array $m) => $m[1].($ids[$m[2]] ?? $m[2]).'"',
                $joined,
            );

            $into = self::withNamespacesOf($into, $oldXml);
            $into = (string) preg_replace('#</xdr:wsDr>\s*$#', $joined.'</xdr:wsDr>', $into);
            $new->put($newDrawing, $into);
            $carried[] = count($shapes).' shape'.(count($shapes) === 1 ? '' : 's')." on “{$name}”";
        }
    }

    /**
     * A picture nobody moved, kept exactly where Excel had it: PhpSpreadsheet
     * keeps a picture's place in whole pixels, Excel in EMUs (9525 a pixel),
     * so each save would nudge it by up to a pixel. A picture in the same
     * cells and within a pixel of where it was gets its place back as it was.
     */
    private static function keepAnchors(Package $old, Package $new): void
    {
        $newSheets = self::sheets($new);

        foreach (self::sheets($old) as $name => $oldSheet) {
            $oldDrawing = self::drawingOf($old, $oldSheet);
            $newDrawing = isset($newSheets[$name]) ? self::drawingOf($new, $newSheets[$name]) : null;

            if ($oldDrawing === null || $newDrawing === null) {
                continue;
            }

            $was = self::placesOf((string) $old->get($oldDrawing));
            $xml = (string) $new->get($newDrawing);
            $changed = false;

            foreach (self::placesOf($xml) as $place) {
                foreach ($was as $at => $before) {
                    if (self::samePlace($place['numbers'], $before['numbers'])) {
                        $xml = str_replace($place['xml'], $before['xml'], $xml);
                        unset($was[$at]);
                        $changed = true;

                        break;
                    }
                }
            }

            if ($changed) {
                $new->put($newDrawing, $xml);
            }
        }
    }

    /**
     * Each picture's place: its from/to markup and their numbers.
     *
     * @return list<array{xml: string, numbers: list<int>}>
     */
    private static function placesOf(string $drawing): array
    {
        preg_match_all('#<xdr:twoCellAnchor\b[^>]*>\s*(<xdr:from>.*?</xdr:to>)(?=\s*<xdr:pic\b)#s', $drawing, $found);

        return array_map(function (string $xml) {
            preg_match_all('#<xdr:(?:col|colOff|row|rowOff)>(\d+)</xdr:#', $xml, $numbers);

            return ['xml' => $xml, 'numbers' => array_map('intval', $numbers[1])];
        }, $found[1]);
    }

    /**
     * The same cells, and offsets within a pixel.
     *
     * @param  list<int>  $a
     * @param  list<int>  $b
     */
    private static function samePlace(array $a, array $b): bool
    {
        if (count($a) !== 8 || count($b) !== 8) {
            return false;
        }

        foreach ([0, 2, 4, 6] as $cell) {
            if ($a[$cell] !== $b[$cell] || abs($a[$cell + 1] - $b[$cell + 1]) > 9525) {
                return false;
            }
        }

        return true;
    }

    /** A sheet given a drawing of its own, empty, for shapes to go in; its path. */
    private static function newDrawing(Package $zip, string $sheet, string $like): string
    {
        $n = 1;

        while ($zip->has("xl/drawings/drawing{$n}.xml")) {
            $n++;
        }

        $part = "xl/drawings/drawing{$n}.xml";
        preg_match('#<xdr:wsDr\b[^>]*>#', $like, $root);
        $zip->put($part, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'."\n".($root[0] ?? '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">').'</xdr:wsDr>');
        self::addOverride($zip, $part, self::DRAWING_MIME);
        $id = self::addRel($zip, $sheet, self::DRAWING_TYPE, '../drawings/drawing'.$n.'.xml');

        // The sheet says where its drawing is, in its place among the sheet's parts
        $xml = (string) $zip->get($sheet);

        if (! str_contains($xml, 'xmlns:r=')) {
            $xml = (string) preg_replace('#<worksheet\b#', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', $xml, 1);
        }

        $tag = '<drawing r:id="'.$id.'"/>';
        $xml = preg_match('#<(legacyDrawing|legacyDrawingHF|drawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b#', $xml, $m, PREG_OFFSET_CAPTURE)
            ? substr_replace($xml, $tag, (int) $m[0][1], 0)
            : str_replace('</worksheet>', $tag.'</worksheet>', $xml);
        $zip->put($sheet, $xml);

        return $part;
    }

    /** `$into`'s root with every namespace `$from`'s root declares that it lacks. */
    private static function withNamespacesOf(string $into, string $from): string
    {
        if (! preg_match('#<xdr:wsDr\b[^>]*>#', $from, $fromRoot) || ! preg_match('#<xdr:wsDr\b[^>]*>#', $into, $intoRoot)) {
            return $into;
        }

        preg_match_all('#\sxmlns:(\w+)="[^"]*"#', $fromRoot[0], $declared, PREG_SET_ORDER);
        $root = $intoRoot[0];

        foreach ($declared as [$whole, $prefix]) {
            if (! str_contains($root, 'xmlns:'.$prefix.'=')) {
                $root = substr($root, 0, -1).$whole.'>';
            }
        }

        return str_replace($intoRoot[0], $root, $into);
    }

    // ------------------------------------------------------------ Reading

    /** @return array<string, string> a sheet's name to its part */
    private static function sheets(Package $zip): array
    {
        $book = self::xml($zip->get('xl/workbook.xml'));

        if ($book === null) {
            return [];
        }

        $targets = [];

        foreach (self::rels($zip, 'xl/workbook.xml') as $rel) {
            $targets[$rel['id']] = $rel['part'];
        }

        $sheets = [];

        foreach ($book->sheets->sheet ?? [] as $sheet) {
            $id = (string) $sheet->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'];

            if (isset($targets[$id])) {
                $sheets[(string) $sheet['name']] = $targets[$id];
            }
        }

        return $sheets;
    }

    private static function drawingOf(Package $zip, string $sheet): ?string
    {
        foreach (self::rels($zip, $sheet) as $rel) {
            if ($rel['type'] === self::DRAWING_TYPE) {
                return $rel['part'];
            }
        }

        return null;
    }

    /** @return array<string, string> a person's id to their name */
    private static function people(Package $zip): array
    {
        $people = [];

        foreach (self::rels($zip, 'xl/workbook.xml') as $rel) {
            if (str_ends_with($rel['type'], '/person')) {
                foreach (self::xml($zip->get($rel['part']))?->children() ?? [] as $person) {
                    $people[(string) $person['id']] = (string) $person['displayName'];
                }
            }
        }

        return $people;
    }

    /**
     * A part's relationships, each with where it points as a part's path.
     *
     * @return list<array{id: string, type: string, target: string, part: string}>
     */
    private static function rels(Package $zip, string $owner): array
    {
        $path = $owner === '' ? '_rels/.rels' : dirname($owner).'/_rels/'.basename($owner).'.rels';
        $xml = self::xml($zip->get($path));
        $rels = [];

        foreach ($xml?->children() ?? [] as $rel) {
            if ((string) $rel['TargetMode'] === 'External') {
                continue;
            }

            $target = (string) $rel['Target'];
            $rels[] = ['id' => (string) $rel['Id'], 'type' => (string) $rel['Type'], 'target' => $target, 'part' => self::resolve($owner, $target)];
        }

        return $rels;
    }

    /** Adds a relationship to `$owner` (the package itself when ''): its id. */
    private static function addRel(Package $zip, string $owner, string $type, string $target): string
    {
        $path = $owner === '' ? '_rels/.rels' : dirname($owner).'/_rels/'.basename($owner).'.rels';
        $xml = $zip->get($path);
        $xml = is_string($xml) && $xml !== ''
            ? $xml
            : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'."\n".'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
        // An empty one is written closed on itself: opened, to take one
        $xml = (string) preg_replace('#<Relationships\b([^>]*?)\s*/>#', '<Relationships$1></Relationships>', $xml, 1);

        foreach (self::rels($zip, $owner) as $rel) {
            if ($rel['type'] === $type && $rel['part'] === self::resolve($owner, $target)) {
                return $rel['id'];
            }
        }

        $n = 1;

        while (str_contains($xml, 'Id="rIdKept'.$n.'"')) {
            $n++;
        }

        $id = 'rIdKept'.$n;
        $xml = str_replace('</Relationships>', '<Relationship Id="'.$id.'" Type="'.htmlspecialchars($type, ENT_XML1).'" Target="'.htmlspecialchars($target, ENT_XML1).'"/></Relationships>', $xml);
        $zip->put($path, $xml);

        return $id;
    }

    private static function overrideOf(Package $zip, string $part): ?string
    {
        $types = (string) $zip->get('[Content_Types].xml');

        return preg_match('#<Override\b[^>]*PartName="/'.preg_quote($part, '#').'"[^>]*ContentType="([^"]+)"#', $types, $m)
            || preg_match('#<Override\b[^>]*ContentType="([^"]+)"[^>]*PartName="/'.preg_quote($part, '#').'"#', $types, $m)
            ? $m[1]
            : null;
    }

    private static function addOverride(Package $zip, string $part, string $mime): void
    {
        $types = (string) $zip->get('[Content_Types].xml');

        if (str_contains($types, 'PartName="/'.$part.'"')) {
            return;
        }

        $zip->put('[Content_Types].xml', str_replace('</Types>', '<Override PartName="/'.htmlspecialchars($part, ENT_XML1).'" ContentType="'.htmlspecialchars($mime, ENT_XML1).'"/></Types>', $types));
    }

    /** Where a relationship's target is, as a part's path from the package's root. */
    private static function resolve(string $owner, string $target): string
    {
        if (str_starts_with($target, '/')) {
            return ltrim($target, '/');
        }

        $parts = [];

        foreach (explode('/', ($owner === '' ? '' : dirname($owner).'/').$target) as $piece) {
            if ($piece === '..') {
                array_pop($parts);
            } elseif ($piece !== '' && $piece !== '.') {
                $parts[] = $piece;
            }
        }

        return implode('/', $parts);
    }

    private static function xml(string|false $text): ?\SimpleXMLElement
    {
        if (! is_string($text) || $text === '') {
            return null;
        }

        $previous = libxml_use_internal_errors(true);

        try {
            $xml = simplexml_load_string($text, options: LIBXML_NONET);

            return $xml === false ? null : $xml;
        } finally {
            libxml_use_internal_errors($previous);
        }
    }
}
