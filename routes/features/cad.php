<?php

use App\Http\Controllers\Board\CadController;
use App\Http\Controllers\Board\CadMaterialController;
use Illuminate\Support\Facades\Route;

// Parts drawn to the millimetre for a laser to cut (#97). Each is kept as a
// board and drawn on with the board's page, but lives here: its list, making
// one, drawing it and its sheet. /boards/{board} sends one here.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('cad', [CadController::class, 'index'])->name('cad.index');
        Route::post('cad', [CadController::class, 'store'])->middleware('throttle:30,1')->name('cad.store');
    });

    // One's own materials, kept with them on every device
    Route::get('cad/materials', [CadMaterialController::class, 'index'])->name('cad.materials.index');
    Route::put('cad/materials', [CadMaterialController::class, 'update'])->middleware('throttle:60,1')->name('cad.materials.update');

    Route::get('cad/{board}', [CadController::class, 'show'])->name('cad.show');
    Route::patch('cad/{board}', [CadController::class, 'update'])->name('cad.update');
});
