<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\SheetEdits;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description('Change a spreadsheet in the Drive by a list of edits, made in order and saved together -- all or none -- the same edits its editor in the app makes, so a person can be editing it there at the same time. Cells are named as in Excel ("B3", "A1:C4"). A value starting "=" is a formula; one starting "\'" is text as typed; "12%", "1,250.50" and "2026-11-21" become numbers and dates as Excel makes them. The edits: {"op":"set","cell":"B3","value":…} (empty clears it) or {"op":"set","cell":"A1","values":[[…],[…]]} (rows of values from that cell); {"op":"clear","range","contents":true,"formats":false}; {"op":"merge_cells"|"unmerge_cells","range":"A1:B2"}; {"op":"insert_rows"|"delete_rows","at":5,"count":1}; {"op":"insert_cols"|"delete_cols","at":"C","count":1}; {"op":"add_sheet","name","at"}; {"op":"rename_sheet","sheet","name"}; {"op":"delete_sheet","sheet"}; {"op":"link","cell","url"} (empty url takes it off); {"op":"style","range", and any of "bold","italic","underline","strikethrough","size":12,"color":"#RRGGBB","fill":"#RRGGBB" or null,"align":"left|center|right|","wrap","format":"#,##0.00","border":"all|outline|bottom|top|top_bottom|none"}; {"op":"width","at":"C","count":1,"px":120} and {"op":"height","at":5,"count":1,"px":30} (px null: the usual size); {"op":"picture","n":0, and any of "at" (the cell its top left is in),"x","y" (pixels into it),"w","h"} to move or size a picture by its number from get-file, or {"op":"picture","n":0,"remove":true}; {"op":"add_picture","file":"<a Drive picture\'s ref_id>","at":"B3"}. Each but add_sheet may name its "sheet" (name or number from 0); left out, the "sheet" given here, else the first. Formulas are worked out again on saving. Saved in the file\'s own format; a Numbers or xlsb file is saved as a new xlsx beside it. The first change keeps the file as it was, as "<name> (original)". Answers with its sheets and what the cells it changed show now.')]
class EditSpreadsheet extends DriveTool
{
    use ReadsSheets;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'sheet' => $schema->string()->max(100)->description('The sheet the edits are made on when they name none: by name or number from 0.'),
            'edits' => $schema->array()->max(SheetEdits::MOST_OPS)->items(
                $schema->object([
                    'op' => $schema->string()->enum(SheetEdits::OPS)->required(),
                ])->description('One edit: its "op" and what that edit takes (see the tool\'s description).'),
            )->description('The edits, made in order.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'sheet' => ['nullable', 'string', 'max:100'],
            'edits' => ['required', 'array', 'min:1', 'max:'.SheetEdits::MOST_OPS],
            'edits.*' => ['array'],
            'edits.*.op' => ['required', 'string', 'in:'.implode(',', SheetEdits::OPS)],
        ]);

        $file = $this->findFile($owner, $validated['ref_id']);

        if (! $file) {
            return Response::error("File {$validated['ref_id']} was not found.");
        }

        if (! DriveSheets::wanted($file)) {
            return Response::error("\"{$file->name}\" isn't a spreadsheet this can read.");
        }

        $edits = array_map(
            fn (array $edit) => filled($validated['sheet'] ?? null) && ! array_key_exists('sheet', $edit) && $edit['op'] !== 'add_sheet'
                ? [...$edit, 'sheet' => $validated['sheet']]
                : $edit,
            array_values($request->get('edits')),
        );

        try {
            // Shown to whoever has it open as Claude's
            $done = SheetEdits::apply($file, $edits, $user, via: 'claude');
            $saved = $done['file'];

            return Response::structured([
                ...$this->summary($saved),
                'saved_as_new' => $saved->is($file) ? null : 'Saved as a new xlsx beside it: edit this one ('.$saved->ref_id.') from now on.',
                'kept_original' => $done['kept_original'] ? 'The file as it was is kept as "'.$saved->source?->name.'".' : null,
                'sheets' => $this->sheetList($saved),
                'cells' => $this->touchedCells($saved, $done['touched']),
                'also' => array_values(array_filter(array_map(fn (array $one) => str_contains($one['range'], ' ') ? $one['sheet'].': '.$one['range'] : null, $done['touched']))),
            ]);
        } catch (RuntimeException $e) {
            return Response::error($e->getMessage());
        }
    }
}
