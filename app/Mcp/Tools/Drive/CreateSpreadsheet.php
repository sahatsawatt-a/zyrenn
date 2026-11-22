<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Support\Spreadsheet\SheetEdits;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description('Make a new spreadsheet in the Drive: an Excel file (or ".ods", ".csv" by its name\'s ending), with the sheets named (one "Sheet1" when none) and, if given, rows of values from A1 of the first sheet -- a value starting "=" is a formula. Change it after with edit-spreadsheet; the user can open and edit it in the Drive.')]
class CreateSpreadsheet extends DriveTool
{
    use ReadsSheets;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'name' => $schema->string()->max(200)->description('Its name, e.g. "Budget 2027" or "Budget 2027.xlsx".')->required(),
            'folder' => $this->folderArgument($schema, 'The folder it goes in, e.g. "Finance/2027"; made when it isn\'t there.'),
            'sheets' => $schema->array()->max(50)->items($schema->string()->max(31))->description('Its sheets\' names, in order.'),
            'values' => $schema->array()->max(5000)->items($schema->array())->description('Rows of values for the first sheet, from A1: [["Item", "Cost"], ["Pump", 350], ["Total", "=SUM(B2:B2)"]].'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:200'],
            'folder' => ['nullable', 'string', 'max:1000'],
            'sheets' => ['nullable', 'array', 'max:50'],
            'sheets.*' => ['string', 'max:31'],
            'values' => ['nullable', 'array', 'max:5000'],
            'values.*' => ['array'],
        ]);

        try {
            $folder = filled($validated['folder'] ?? null) ? $this->ensureFolderAt($owner, $validated['folder'], $user) : null;
            $file = SheetEdits::blank($validated['name'], $owner, $folder, $user, array_values($validated['sheets'] ?? []));

            if (! empty($validated['values'])) {
                // Made just now: nothing of it to keep as it was
                $file = SheetEdits::apply($file, [['op' => 'set', 'cell' => 'A1', 'values' => $validated['values']]], $user, keepOriginal: false)['file'];
            }
        } catch (RuntimeException $e) {
            return Response::error($e->getMessage());
        }

        return Response::structured([...$this->summary($file), 'sheets' => $this->sheetList($file)]);
    }
}
