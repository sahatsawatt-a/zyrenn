<?php

use App\Http\Controllers\Sheets\SpreadsheetController;
use Illuminate\Support\Facades\Route;

// The Spreadsheets app (#189): the spreadsheets in a space's Drive, each on its
// own page. Their cells, rows and edits are the Drive's (drive.files.sheet.*).
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('sheets', [SpreadsheetController::class, 'index'])->name('sheets.index');
        Route::post('sheets', [SpreadsheetController::class, 'store'])->middleware('throttle:30,1')->name('sheets.store');
    });

    Route::get('sheets/{file}', [SpreadsheetController::class, 'show'])->name('sheets.show');
});
