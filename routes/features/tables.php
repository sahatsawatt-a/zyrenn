<?php

use App\Http\Controllers\Table\TableColumnController;
use App\Http\Controllers\Table\TableController;
use App\Http\Controllers\Table\TableExcelController;
use App\Http\Controllers\Table\TableFolderController;
use App\Http\Controllers\Table\TableFormulaPreviewController;
use App\Http\Controllers\Table\TableRowController;
use App\Http\Controllers\Table\TableSavedViewController;
use App\Http\Controllers\Table\TableSheetImportController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::resource('tables', TableController::class)->only(['index', 'store']);
        Route::resource('table-folders', TableFolderController::class)->only(['store']);
    });

    Route::resource('tables', TableController::class)->only(['show', 'update', 'destroy']);
    Route::resource('table-folders', TableFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['table-folders' => 'folder']);

    // The grid saves as it goes; each of these answers with JSON
    Route::prefix('tables/{table}')->name('tables.')->group(function () {
        Route::post('rows', [TableRowController::class, 'store'])->name('rows.store');
        Route::patch('rows/{row}', [TableRowController::class, 'update'])
            ->whereNumber('row')->name('rows.update');
        Route::post('rows/{row}/duplicate', [TableRowController::class, 'duplicate'])
            ->whereNumber('row')->name('rows.duplicate');
        Route::post('rows/restore', [TableRowController::class, 'restore'])->name('rows.restore');
        Route::post('rows/import', [TableRowController::class, 'import'])->middleware('throttle:60,1')->name('rows.import');
        // A spreadsheet's sheets read for an import: from the device or the Drive
        Route::post('import-sheet', TableSheetImportController::class)->middleware('throttle:30,1')->name('import-sheet');
        // A formula as it is written: what it comes to on the first rows, or what is wrong
        Route::post('formula-preview', TableFormulaPreviewController::class)->middleware('throttle:240,1')->name('formula-preview');
        // The rows and columns shown, as an Excel workbook
        Route::post('excel', [TableExcelController::class, 'store'])->middleware('throttle:20,1')->name('excel');
        Route::delete('rows', [TableRowController::class, 'destroy'])->name('rows.destroy');

        // How this person looks at it: the grid or a view, kept for them alone
        Route::put('look', [TableController::class, 'look'])->name('look');

        // Saved views, shared with everyone who may see it; found within their table
        Route::post('views', [TableSavedViewController::class, 'store'])->name('views.store');
        Route::patch('views/{view}', [TableSavedViewController::class, 'update'])
            ->scopeBindings()->name('views.update');
        Route::delete('views/{view}', [TableSavedViewController::class, 'destroy'])
            ->scopeBindings()->name('views.destroy');

        // A column is named within its table, so it is found there and nowhere else
        Route::post('columns', [TableColumnController::class, 'store'])->name('columns.store');
        Route::patch('columns/{column:name}', [TableColumnController::class, 'update'])
            ->scopeBindings()->name('columns.update');
        Route::delete('columns/{column:name}', [TableColumnController::class, 'destroy'])
            ->scopeBindings()->name('columns.destroy');
    });
});
