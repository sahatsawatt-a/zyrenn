<?php

namespace App\Http\Controllers\Design;

use App\Http\Controllers\Controller;
use App\Models\Design\Design;
use App\Support\Design\BillTable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A design's bill of materials kept as a table (#151): the page works the
 * bill out from what it builds and sends its rows; this keeps them, with
 * any prices and links typed in before.
 */
class DesignBillController extends Controller
{
    public function store(Request $request, Design $design): JsonResponse
    {
        Gate::authorize('update', $design);

        $validated = $request->validate([
            'rows' => ['required', 'array', 'max:500'],
            'rows.*.part' => ['required', 'string', 'max:255'],
            'rows.*.size' => ['nullable', 'string', 'max:255'],
            'rows.*.kind' => ['required', 'in:Buy,Make'],
            'rows.*.count' => ['required', 'integer', 'min:1', 'max:100000'],
        ]);

        $table = BillTable::keep($design, $request->user(), $validated['rows']);

        return response()->json([
            'ref_id' => $table->ref_id,
            'title' => $table->title,
            'url' => route('tables.show', $table),
        ]);
    }
}
