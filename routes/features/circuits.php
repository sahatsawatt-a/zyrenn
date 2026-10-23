<?php

use App\Http\Controllers\Board\CircuitController;
use Illuminate\Support\Facades\Route;

// Breadboards wired and run (#105). Each is kept as a board and drawn on with
// the board's page, but lives here: its list, making one, and wiring it.
// /boards/{board} sends one here.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('circuits', [CircuitController::class, 'index'])->name('circuits.index');
        Route::post('circuits', [CircuitController::class, 'store'])->middleware('throttle:30,1')->name('circuits.store');
    });

    Route::get('circuits/{board}', [CircuitController::class, 'show'])->name('circuits.show');
});
