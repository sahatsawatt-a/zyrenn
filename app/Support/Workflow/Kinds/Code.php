<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Code: a codebase read, cut, fingerprinted and compared. Run by
 * Steps\CodeSteps.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Code
{
    /**
     * Built-in, needing no account. What one hands the next is kept in the
     * Drive, too large to give out (CodeSteps).
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $zip = ['name' => 'file', 'label' => 'Codebase', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("repo").file }}', 'help' => 'A zip of it in the Drive: "GitHub: read a repository" gives one, or put one there.'];
        $only = ['name' => 'only', 'label' => 'Only', 'type' => 'template', 'required' => false, 'placeholder' => 'app/**, resources/js/**', 'help' => 'Paths to keep to, with commas between: * is any part of a name, ** any folders; one without a slash is a name anywhere (*.php). Empty, every file. vendor, node_modules, builds and lock files are left out unless named here.'];
        $not = ['name' => 'not', 'label' => 'Not', 'type' => 'template', 'required' => false, 'placeholder' => 'tests/**, *.test.ts', 'help' => 'Paths to leave out too.'];
        $folder = ['name' => 'folder', 'label' => 'Kept in', 'type' => 'template', 'required' => false, 'default' => 'Code', 'help' => 'A Drive folder; a file of the same name there is written over.'];
        $name = ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'help' => 'Empty, named after what it was made from.'];

        return [
            Kind::of('code.files', Steps\CodeSteps::class, 'Code: list the files', 'folder-tree', 'Lists a codebase\'s files and counts its lines by language. Gives out files (the first 500, each with its path, language and lines), count, lines, languages -- each with its files and lines -- and cut, true when there were more than 500.', [$zip, $only, $not]),
            Kind::of('code.pieces', Steps\CodeSteps::class, 'Code: split into pieces', 'scissors', 'Cuts a codebase into pieces to compare: its functions and other blocks, found by braces or (Python) by indentation, or windows of lines. They are kept in the Drive with their text, for "Code: fingerprint". Gives out file, count, files and lines.', [
                $zip,
                $only,
                $not,
                ['name' => 'by', 'label' => 'Pieces', 'type' => 'choice', 'required' => true, 'default' => 'blocks', 'options' => ['blocks' => 'Functions and blocks (windows where a language has none)', 'windows' => 'Windows of lines']],
                ['name' => 'least', 'label' => 'At least', 'type' => 'number', 'required' => false, 'default' => 6, 'help' => 'Lines, not counting blank ones: shorter pieces are left out.'],
                ['name' => 'window', 'label' => 'Window', 'type' => 'number', 'required' => false, 'default' => 30, 'help' => 'Lines in a window; each overlaps the next by half.'],
                $folder,
                $name,
            ]),
            Kind::of('code.fingerprint', Steps\CodeSteps::class, 'Code: fingerprint', 'fingerprint', 'Makes each piece a fingerprint that a copy of it shares, even reordered a little -- and, with names ignored, renamed. Works on "Code: split into pieces"\'s file, or on any list of texts an earlier step gave out (notes, messages). Kept in the Drive, for "Code: find alike pieces". Gives out file, count, and left_out: pieces too short to say anything by, or lists of values.', [
                [...$zip, 'label' => 'Pieces', 'required' => false, 'placeholder' => '{{ node("pieces").file }}', 'help' => '"Code: split into pieces"\'s file. Empty, the list below.'],
                ['name' => 'items', 'label' => 'Or a list', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("notes").notes }}', 'help' => 'Texts, or records each with a text and a path or title.'],
                ['name' => 'names', 'label' => 'Names', 'type' => 'choice', 'required' => true, 'default' => 'keep', 'options' => ['keep' => 'Count: only copies alike in their names too', 'ignore' => 'Ignore: copies with their names changed match too']],
                ['name' => 'run', 'label' => 'Run', 'type' => 'number', 'required' => false, 'default' => 5, 'help' => 'Tokens taken together, 2 to 12: fewer finds looser likeness.'],
                ['name' => 'data', 'label' => 'Lists of values', 'type' => 'choice', 'required' => true, 'default' => 'leave', 'options' => ['leave' => 'Left out: alike in shape, nothing to make one of', 'keep' => 'Kept']],
                $folder,
                $name,
            ]),
            Kind::of('code.similar', Steps\CodeSteps::class, 'Code: find alike pieces', 'copy', 'Finds the pieces alike enough to be copies of one another, and groups each with its copies -- the largest repeat first: what to make one of. Gives out groups (each with alike, least, copies, lines, repeated and its pieces, by path and lines), count, repeated (the lines that would go), compared, text (a report to read, or give an AI to suggest how) and file: every group, kept in the Drive.', [
                [...$zip, 'label' => 'Fingerprints', 'placeholder' => '{{ node("fingerprint").file }}', 'help' => '"Code: fingerprint"\'s file.'],
                ['name' => 'least', 'label' => 'At least', 'type' => 'number', 'required' => false, 'default' => 80, 'help' => 'Percent alike, 30 to 100.'],
                ['name' => 'lines', 'label' => 'Pieces of at least', 'type' => 'number', 'required' => false, 'default' => 6, 'help' => 'Lines: shorter ones are not compared.'],
                ['name' => 'same_file', 'label' => 'Within one file', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Counted too', 'no' => 'Only copies in other files']],
                ['name' => 'most', 'label' => 'Groups given out', 'type' => 'number', 'required' => false, 'default' => 20, 'help' => 'The largest, at most 50; the file has them all.'],
                $folder,
                $name,
            ]),
        ];
    }
}
