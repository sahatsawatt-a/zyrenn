<?php

use App\Http\Controllers\Board\CadController;
use Illuminate\Support\Facades\Route;

// Parts drawn to the millimetre for a laser to cut (#97). Each is kept as a
// board and drawn on with the board's page, but lives here: its list, making
// one, drawing it and its sheet. /boards/{board} sends one here.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('cad', [CadController::class, 'index'])->name('cad.index');
        Route::post('cad', [CadController::class, 'store'])->middleware('throttle:30,1')->name('cad.store');
    });

    Route::get('cad/{board}', [CadController::class, 'show'])->name('cad.show');
    Route::patch('cad/{board}', [CadController::class, 'update'])->name('cad.update');
});
