<?php

namespace App\Support\Note;

use RuntimeException;
use ZipArchive;

/**
 * A note as a Word document (.docx), made from the same portable note the
 * Markdown export writes (NoteExport::portable): its diagrams already
 * pictures, its tables written out, its quizzes and exercises as questions
 * then answers, its live values as what they come to now. Headings, the
 * marks on words, links, lists (ticked ones too), quotes and callouts, code,
 * rules, page breaks and tables keep Word's own styles, so the document can
 * be restyled there; the pictures it packed are put in at their size, up to
 * the page's width. A picture or video that lives elsewhere on the web is
 * left as a link to it, never fetched.
 *
 * Written by hand, as Office Open XML in a zip: nothing to install.
 */
final class NoteDocx
{
    /** The widest a picture is put in, in EMUs: 6 inches, an A4 or Letter page's width between its margins. */
    private const WIDEST = 5486400;

    /** EMUs to a pixel, at 96 to the inch. */
    private const EMU_PER_PIXEL = 9525;

    private const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

    private const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

    /** @var list<array{id: string, type: string, target: string, external: bool}> */
    private array $rels = [];

    /** @var array<string, string> what goes in word/media, by name */
    private array $media = [];

    /** @var array<string, string> the rel id of each packed file put in, by its path */
    private array $embedded = [];

    /** @var list<array{ilvl: int, start: int}> the ordered lists, each numbered afresh */
    private array $ordered = [];

    private int $pictures = 0;

    /**
     * @param  array<string, string>  $files  what the portable note packed, by path
     * @param  array{header?: string, footer?: string, numbers?: bool, date?: string}  $margins
     */
    private function __construct(private array $files, private array $margins = []) {}

    /**
     * The document's bytes.
     *
     * @param  array<string, mixed>  $doc  the portable note (Tiptap JSON)
     * @param  array<string, string>  $files  what it packed beside it, by path ("assets/plan.png")
     * @param  array{header?: string, footer?: string, numbers?: bool, date?: string}  $margins  the note's own header and footer, as its PDF has them ({page}, {pages}, {title}, {date} filled in), and page numbers at the footer's right unless numbers is false
     */
    public static function make(string $title, array $doc, array $files, array $margins = []): string
    {
        $word = new self($files, $margins);
        $body = $word->paragraph([['type' => 'text', 'text' => $title === '' ? 'Untitled' : $title]], ['style' => 'Title'])
            .$word->blocks($doc['content'] ?? [], []);

        return $word->zip($title, $body);
    }

    /**
     * @param  array<int, mixed>  $blocks
     * @param  array{style?: string, ilvl?: int, num?: int, bold?: bool, quote?: bool}  $at
     */
    private function blocks(array $blocks, array $at): string
    {
        $out = '';

        foreach ($blocks as $block) {
            if (is_array($block)) {
                $out .= $this->block($block, $at);
            }
        }

        return $out;
    }

    /**
     * @param  array<string, mixed>  $block
     * @param  array{style?: string, ilvl?: int, num?: int, bold?: bool, quote?: bool}  $at
     */
    private function block(array $block, array $at): string
    {
        $content = is_array($block['content'] ?? null) ? $block['content'] : [];
        $attrs = is_array($block['attrs'] ?? null) ? $block['attrs'] : [];
        $quoted = ! empty($at['quote']) ? ['style' => 'Quote'] : [];

        switch ($block['type'] ?? '') {
            case 'heading':
                $level = max(1, min(6, (int) ($attrs['level'] ?? 1)));

                return $this->paragraph($content, ['style' => 'Heading'.$level]);
            case 'paragraph':
                return $this->paragraph($content, [...$quoted, ...$at]);
            case 'bulletList':
                return $this->items($content, $at, 1, null);
            case 'taskList':
                return $this->items($content, $at, 1, 'task');
            case 'orderedList':
                $this->ordered[] = ['ilvl' => $this->depth($at), 'start' => max(1, (int) ($attrs['start'] ?? 1))];

                // Numbers 1 and 2 are the bullets and the plain count; each list after is its own
                return $this->items($content, $at, count($this->ordered) + 2, null);
            case 'blockquote':
            case 'callout':
                $icon = trim((string) ($attrs['icon'] ?? ''));
                $first = $content[0] ?? null;

                // A callout's icon before its first words, as the Markdown has it
                if ($icon !== '' && is_array($first) && ($first['type'] ?? '') === 'paragraph') {
                    $content[0]['content'] = [['type' => 'text', 'text' => $icon.' '], ...($first['content'] ?? [])];
                }

                return $this->blocks($content, [...$at, 'quote' => true]);
            case 'reveal':
                $line = trim(str_replace("\n", ' ', (string) ($attrs['title'] ?? ''))) ?: 'Answer';

                return $this->paragraph([['type' => 'text', 'text' => $line, 'marks' => [['type' => 'bold']]]], $quoted)
                    .$this->blocks($content, $at);
            case 'codeBlock':
                $text = rtrim(implode('', array_map(fn ($node) => is_array($node) ? (string) ($node['text'] ?? '') : '', $content)), "\n");

                return implode('', array_map(
                    fn (string $line) => $this->paragraph($line === '' ? [] : [['type' => 'text', 'text' => $line]], ['style' => 'Code']),
                    explode("\n", $text),
                ));
            case 'blockMath':
                return $this->paragraph([['type' => 'text', 'text' => (string) ($attrs['latex'] ?? '')]], ['style' => 'Code']);
            case 'horizontalRule':
                return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>';
            case 'pageBreak':
                return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
            case 'table':
                return $this->table($content);
            case 'image':
                return $this->picture((string) ($attrs['src'] ?? ''), trim((string) ($attrs['alt'] ?? '')));
            case 'video':
                $src = (string) ($attrs['src'] ?? '');
                $name = trim((string) ($attrs['title'] ?? '')) ?: 'Video';

                return $src === '' ? '' : $this->paragraph([['type' => 'text', 'text' => '▶ '.$name, 'marks' => [['type' => 'link', 'attrs' => ['href' => $src]]]]], $quoted);
            case 'youtube':
                $video = (string) ($attrs['video'] ?? '');
                $name = trim((string) ($attrs['caption'] ?? '')) ?: 'Watch on YouTube';

                return $video === '' ? '' : $this->paragraph([['type' => 'text', 'text' => '▶ '.$name, 'marks' => [['type' => 'link', 'attrs' => ['href' => 'https://www.youtube.com/watch?v='.rawurlencode($video)]]]]], $quoted);
            default:
                // Anything else the app draws: what it holds, as blocks, or as words when it holds words
                if ($content === []) {
                    return '';
                }

                return self::isInline($content[0]) ? $this->paragraph($content, [...$quoted, ...$at]) : $this->blocks($content, $at);
        }
    }

    /**
     * A list's items, each a numbered or bulleted paragraph at its depth,
     * what else it holds under it.
     *
     * @param  array<int, mixed>  $items
     * @param  array{style?: string, ilvl?: int, num?: int, bold?: bool, quote?: bool}  $at
     */
    private function items(array $items, array $at, int $num, ?string $kind): string
    {
        $ilvl = $this->depth($at);
        $out = '';

        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }

            $children = is_array($item['content'] ?? null) ? $item['content'] : [];
            $first = is_array($children[0] ?? null) && in_array($children[0]['type'] ?? '', ['paragraph', 'heading'], true) ? array_shift($children) : null;
            $words = is_array($first['content'] ?? null) ? $first['content'] : [];

            if ($kind === 'task') {
                array_unshift($words, ['type' => 'text', 'text' => (($item['attrs']['checked'] ?? false) ? '☑' : '☐').' ']);
            }

            // A ticked list is its boxes alone, not bullets as well
            $out .= $this->paragraph($words, $kind === 'task'
                ? ['style' => 'ListParagraph', 'ilvl' => $ilvl + 1, 'quote' => $at['quote'] ?? false]
                : ['style' => 'ListParagraph', 'ilvl' => $ilvl, 'num' => $num, 'quote' => $at['quote'] ?? false]);
            // What is under it: a list one deeper, or more paragraphs in line with it
            $out .= $this->blocks($children, ['ilvl' => $ilvl + 1, 'quote' => $at['quote'] ?? false]);
        }

        return $out;
    }

    /** @param array{ilvl?: int} $at */
    private function depth(array $at): int
    {
        return min(8, $at['ilvl'] ?? 0);
    }

    /**
     * @param  array<int, mixed>  $rows
     */
    private function table(array $rows): string
    {
        $columns = 0;
        $out = '';

        foreach ($rows as $row) {
            if (! is_array($row)) {
                continue;
            }

            $cells = array_values(array_filter($row['content'] ?? [], 'is_array'));
            $columns = max($columns, array_sum(array_map(fn (array $cell) => max(1, (int) ($cell['attrs']['colspan'] ?? 1)), $cells)));
            $out .= '<w:tr>';

            foreach ($cells as $cell) {
                $header = ($cell['type'] ?? '') === 'tableHeader';
                $span = max(1, (int) ($cell['attrs']['colspan'] ?? 1));
                $inside = $this->blocks(is_array($cell['content'] ?? null) ? $cell['content'] : [], $header ? ['bold' => true] : []);

                $out .= '<w:tc><w:tcPr>'.($span > 1 ? '<w:gridSpan w:val="'.$span.'"/>' : '')
                    .($header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '')
                    .'</w:tcPr>'.($inside === '' ? '<w:p/>' : $inside).'</w:tc>';
            }

            $out .= '</w:tr>';
        }

        if ($columns === 0) {
            return '';
        }

        $border = fn (string $side) => '<w:'.$side.' w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>';

        return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>'
            .implode('', array_map($border, ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']))
            .'</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'
            .str_repeat('<w:gridCol w:w="'.intdiv(9026, $columns).'"/>', $columns).'</w:tblGrid>'.$out.'</w:tbl>'
            // Two tables one after the other would be joined into one
            .'<w:p/>';
    }

    /**
     * A picture the note packed, put in at its size up to the page's width;
     * one that lives elsewhere, a link to it with its words.
     */
    private function picture(string $src, string $alt): string
    {
        $path = rawurldecode($src);
        $bytes = $this->files[$path] ?? null;
        $size = $bytes === null ? false : @getimagesizefromstring($bytes);
        $extension = match ($size === false ? null : $size[2]) {
            IMAGETYPE_PNG => 'png',
            IMAGETYPE_JPEG => 'jpeg',
            IMAGETYPE_GIF => 'gif',
            default => null,
        };

        if ($bytes === null || $size === false || $extension === null || $size[0] < 1 || $size[1] < 1) {
            $words = $alt !== '' ? $alt : ($src !== '' ? basename($path) : 'Picture');

            return $src === '' || str_starts_with($src, 'assets/')
                ? $this->paragraph([['type' => 'text', 'text' => '['.$words.']']], [])
                : $this->paragraph([['type' => 'text', 'text' => $words, 'marks' => [['type' => 'link', 'attrs' => ['href' => $src]]]]], []);
        }

        if (! isset($this->embedded[$path])) {
            $name = 'image'.(count($this->media) + 1).'.'.$extension;
            $this->media[$name] = $bytes;
            $this->embedded[$path] = $this->rel(self::R.'/image', 'media/'.$name, false);
        }

        $width = $size[0] * self::EMU_PER_PIXEL;
        $height = $size[1] * self::EMU_PER_PIXEL;

        // Pictured at twice the note's width (NoteExport): shown at the note's, up to the page's
        if ($width > self::WIDEST) {
            $height = (int) round($height * self::WIDEST / $width);
            $width = self::WIDEST;
        }

        $id = ++$this->pictures;
        $alt = self::x($alt);

        return '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>'
            .'<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'.$width.'" cy="'.$height.'"/>'
            .'<wp:docPr id="'.$id.'" name="Picture '.$id.'" descr="'.$alt.'"/>'
            .'<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            .'<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            .'<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            .'<pic:nvPicPr><pic:cNvPr id="'.$id.'" name="Picture '.$id.'" descr="'.$alt.'"/><pic:cNvPicPr/></pic:nvPicPr>'
            .'<pic:blipFill><a:blip r:embed="'.$this->embedded[$path].'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            .'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'.$width.'" cy="'.$height.'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
            .'</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    }

    /**
     * A paragraph of words, in a style, at a list's place when it is in one.
     *
     * @param  array<int, mixed>  $inline
     * @param  array{style?: string, ilvl?: int, num?: int, bold?: bool, quote?: bool}  $at
     */
    private function paragraph(array $inline, array $at): string
    {
        $style = $at['style'] ?? (! empty($at['quote']) ? 'Quote' : null);
        $props = ($style !== null ? '<w:pStyle w:val="'.$style.'"/>' : '')
            .(isset($at['num']) ? '<w:numPr><w:ilvl w:val="'.($at['ilvl'] ?? 0).'"/><w:numId w:val="'.$at['num'].'"/></w:numPr>' : '')
            // In a list, but not one of its items: in line with the item's words
            .(! isset($at['num']) && ($at['ilvl'] ?? 0) > 0 ? '<w:ind w:left="'.(720 * $at['ilvl']).'"/>' : '');

        return '<w:p>'.($props === '' ? '' : '<w:pPr>'.$props.'</w:pPr>').$this->runs($inline, ! empty($at['bold'])).'</w:p>';
    }

    /**
     * @param  array<int, mixed>  $inline
     */
    private function runs(array $inline, bool $bold): string
    {
        $out = '';

        foreach ($inline as $node) {
            if (! is_array($node)) {
                continue;
            }

            $attrs = is_array($node['attrs'] ?? null) ? $node['attrs'] : [];
            $text = match ($node['type'] ?? '') {
                'text' => (string) ($node['text'] ?? ''),
                'hardBreak' => null,
                'inlineMath' => (string) ($attrs['latex'] ?? ''),
                'formula' => '{{ '.($attrs['expression'] ?? '').' }}',
                'pageLink' => trim((string) ($attrs['text'] ?? '')) ?: trim((string) ($attrs['title'] ?? '')),
                default => self::textIn($node),
            };

            if ($text === null) {
                $out .= '<w:r><w:br/></w:r>';

                continue;
            }

            if ($text === '') {
                continue;
            }

            $marks = [];

            foreach ($node['marks'] ?? [] as $mark) {
                if (is_array($mark) && isset($mark['type'])) {
                    $marks[$mark['type']] = is_array($mark['attrs'] ?? null) ? $mark['attrs'] : [];
                }
            }

            // In the order Word's schema has them, or it calls the file damaged
            $look = (isset($marks['code']) ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '')
                .($bold || isset($marks['bold']) ? '<w:b/>' : '')
                .(isset($marks['italic']) ? '<w:i/>' : '')
                .(isset($marks['strike']) ? '<w:strike/>' : '')
                .(isset($marks['highlight']) ? '<w:highlight w:val="yellow"/>' : '')
                .(isset($marks['underline']) ? '<w:u w:val="single"/>' : '')
                .(isset($marks['code']) ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '')
                .(isset($marks['subscript']) ? '<w:vertAlign w:val="subscript"/>' : '')
                .(isset($marks['superscript']) && ! isset($marks['subscript']) ? '<w:vertAlign w:val="superscript"/>' : '');
            $href = (string) ($marks['link']['href'] ?? '');

            if ($href !== '' && preg_match('#^(https?:|mailto:)#i', $href) === 1) {
                $out .= '<w:hyperlink r:id="'.$this->rel(self::R.'/hyperlink', $href, true).'" w:history="1">'
                    .self::run('<w:rStyle w:val="Hyperlink"/>'.$look, $text).'</w:hyperlink>';
            } else {
                $out .= self::run($look, $text);
            }
        }

        return $out;
    }

    private static function run(string $look, string $text): string
    {
        $lines = explode("\n", $text);

        return '<w:r>'.($look === '' ? '' : '<w:rPr>'.$look.'</w:rPr>')
            .implode('<w:br/>', array_map(fn (string $line) => '<w:t xml:space="preserve">'.self::x($line).'</w:t>', $lines))
            .'</w:r>';
    }

    /** @param array<string, mixed> $node */
    private static function textIn(array $node): string
    {
        return (string) ($node['text'] ?? '').implode('', array_map(
            fn ($child) => is_array($child) ? self::textIn($child) : '',
            is_array($node['content'] ?? null) ? $node['content'] : [],
        ));
    }

    private static function isInline(mixed $node): bool
    {
        return is_array($node) && in_array($node['type'] ?? '', ['text', 'hardBreak', 'inlineMath', 'formula', 'pageLink'], true);
    }

    private function rel(string $type, string $target, bool $external): string
    {
        $id = 'rId'.(count($this->rels) + 10);
        $this->rels[] = ['id' => $id, 'type' => $type, 'target' => $target, 'external' => $external];

        return $id;
    }

    /** Text as XML may hold it: escaped, and without the characters it can't. */
    private static function x(string $text): string
    {
        $text = (string) preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $text);

        return htmlspecialchars($text, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    /**
     * Words for a page's margin as runs: {page} and {pages} as Word's own
     * fields, so each page says its own; {title} and {date} as their words.
     */
    private function marginRuns(string $text, string $title): string
    {
        $look = '<w:rPr><w:color w:val="6B6B6B"/><w:sz w:val="16"/></w:rPr>';
        $parts = preg_split('/(\{page\}|\{pages\}|\{title\}|\{date\})/', mb_substr($text, 0, 200), -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY) ?: [];

        return implode('', array_map(fn (string $part) => match ($part) {
            '{page}' => '<w:fldSimple w:instr=" PAGE "><w:r>'.$look.'<w:t>1</w:t></w:r></w:fldSimple>',
            '{pages}' => '<w:fldSimple w:instr=" NUMPAGES "><w:r>'.$look.'<w:t>1</w:t></w:r></w:fldSimple>',
            '{title}' => '<w:r>'.$look.'<w:t xml:space="preserve">'.self::x($title === '' ? 'Untitled' : $title).'</w:t></w:r>',
            '{date}' => '<w:r>'.$look.'<w:t xml:space="preserve">'.self::x($this->margins['date'] ?? '').'</w:t></w:r>',
            default => '<w:r>'.$look.'<w:t xml:space="preserve">'.self::x(str_replace(["\r", "\n"], ' ', $part)).'</w:t></w:r>',
        }, $parts));
    }

    /**
     * The header and footer parts the note asks for, by their names: none
     * when it has no header, no footer and no page numbers.
     *
     * @return array<string, string>
     */
    private function margins(string $title): array
    {
        $header = trim($this->margins['header'] ?? '');
        $footer = trim($this->margins['footer'] ?? '');
        $numbers = $this->margins['numbers'] ?? true;
        $root = 'xmlns:w="'.self::W.'" xmlns:r="'.self::R.'"';
        $parts = [];

        if ($header !== '') {
            $parts['header1.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr '.$root.'>'
                .'<w:p><w:pPr><w:jc w:val="center"/></w:pPr>'.$this->marginRuns($header, $title).'</w:p></w:hdr>';
        }

        if ($footer !== '' || $numbers) {
            $tab = '<w:r><w:tab/></w:r>';
            // As on the PDF: its words in the middle, the page numbers at the right
            $parts['footer1.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr '.$root.'>'
                .'<w:p><w:pPr><w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="right" w:pos="9026"/></w:tabs></w:pPr>'
                .$tab.$this->marginRuns($footer, $title)
                .($numbers ? $tab.$this->marginRuns('{page} / {pages}', $title) : '')
                .'</w:p></w:ftr>';
        }

        return $parts;
    }

    private function zip(string $title, string $body): string
    {
        $margins = $this->margins($title);
        $path = tempnam(sys_get_temp_dir(), 'docx-');
        $zip = new ZipArchive;

        if ($path === false || $zip->open($path, ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('The document could not be made');
        }

        $images = array_unique(array_map(fn (string $name) => pathinfo($name, PATHINFO_EXTENSION), array_keys($this->media)));

        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            .'<Default Extension="xml" ContentType="application/xml"/>'
            .implode('', array_map(fn (string $extension) => '<Default Extension="'.$extension.'" ContentType="image/'.$extension.'"/>', $images))
            .'<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            .'<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            .'<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
            .'<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            .(isset($margins['header1.xml']) ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : '')
            .(isset($margins['footer1.xml']) ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : '')
            .'</Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="'.self::R.'/officeDocument" Target="word/document.xml"/>'
            .'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            .'</Relationships>');
        $zip->addFromString('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            .'<dc:title>'.self::x($title).'</dc:title><dc:creator>Zyrenn</dc:creator>'
            .'<dcterms:created xsi:type="dcterms:W3CDTF">'.gmdate('Y-m-d\TH:i:s\Z').'</dcterms:created>'
            .'</cp:coreProperties>');
        $zip->addFromString('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="'.self::R.'/styles" Target="styles.xml"/>'
            .'<Relationship Id="rId2" Type="'.self::R.'/numbering" Target="numbering.xml"/>'
            .(isset($margins['header1.xml']) ? '<Relationship Id="rId3" Type="'.self::R.'/header" Target="header1.xml"/>' : '')
            .(isset($margins['footer1.xml']) ? '<Relationship Id="rId4" Type="'.self::R.'/footer" Target="footer1.xml"/>' : '')
            .implode('', array_map(fn (array $rel) => '<Relationship Id="'.$rel['id'].'" Type="'.$rel['type'].'" Target="'.self::x($rel['target']).'"'.($rel['external'] ? ' TargetMode="External"' : '').'/>', $this->rels))
            .'</Relationships>');
        $zip->addFromString('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<w:document xmlns:w="'.self::W.'" xmlns:r="'.self::R.'" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
            .'<w:body>'.$body
            .'<w:sectPr>'
            .(isset($margins['header1.xml']) ? '<w:headerReference w:type="default" r:id="rId3"/>' : '')
            .(isset($margins['footer1.xml']) ? '<w:footerReference w:type="default" r:id="rId4"/>' : '')
            .'<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>'
            .'</w:body></w:document>');
        $zip->addFromString('word/styles.xml', self::styles());
        $zip->addFromString('word/numbering.xml', $this->numbering());

        foreach ($margins as $name => $xml) {
            $zip->addFromString('word/'.$name, $xml);
        }

        foreach ($this->media as $name => $bytes) {
            $zip->addFromString('word/media/'.$name, $bytes);
        }

        $zip->close();
        $bytes = (string) file_get_contents($path);
        unlink($path);

        return $bytes;
    }

    private function numbering(): string
    {
        $levels = function (bool $bullets): string {
            $out = '';

            for ($ilvl = 0; $ilvl < 9; $ilvl++) {
                $out .= '<w:lvl w:ilvl="'.$ilvl.'"><w:start w:val="1"/>'
                    .($bullets
                        ? '<w:numFmt w:val="bullet"/><w:lvlText w:val="'.['•', '◦', '▪'][$ilvl % 3].'"/>'
                        // Counted 1, 2, 3 at every depth, as the note shows it
                        : '<w:numFmt w:val="decimal"/><w:lvlText w:val="%'.($ilvl + 1).'."/>')
                    .'<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="'.(720 * ($ilvl + 1)).'" w:hanging="360"/></w:pPr></w:lvl>';
            }

            return $out;
        };

        $nums = '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>';

        foreach ($this->ordered as $at => $list) {
            $nums .= '<w:num w:numId="'.($at + 3).'"><w:abstractNumId w:val="1"/>'
                .'<w:lvlOverride w:ilvl="'.$list['ilvl'].'"><w:startOverride w:val="'.$list['start'].'"/></w:lvlOverride></w:num>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="'.self::W.'">'
            .'<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>'.$levels(true).'</w:abstractNum>'
            .'<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>'.$levels(false).'</w:abstractNum>'
            .$nums.'</w:numbering>';
    }

    private static function styles(): string
    {
        $heading = fn (int $level, int $size) => '<w:style w:type="paragraph" w:styleId="Heading'.$level.'"><w:name w:val="heading '.$level.'"/>'
            .'<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>'
            .'<w:pPr><w:keepNext/><w:spacing w:before="'.($level <= 2 ? 360 : 240).'" w:after="120"/><w:outlineLvl w:val="'.($level - 1).'"/></w:pPr>'
            .'<w:rPr><w:b/><w:sz w:val="'.$size.'"/></w:rPr></w:style>';

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="'.self::W.'">'
            .'<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Tahoma"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>'
            .'<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
            .'<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
            .'<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>'
            .'<w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:style>'
            .$heading(1, 36).$heading(2, 30).$heading(3, 26).$heading(4, 24).$heading(5, 22).$heading(6, 22)
            .'<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/>'
            .'<w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="BFBFBF"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:color w:val="404040"/></w:rPr></w:style>'
            .'<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/>'
            .'<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>'
            .'<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>'
            .'<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:contextualSpacing/></w:pPr></w:style>'
            .'<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>'
            .'</w:styles>';
    }
}
