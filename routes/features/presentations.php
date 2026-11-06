<?php

use App\Http\Controllers\Board\PresentationController;
use Illuminate\Support\Facades\Route;

// Slides to show. Each is kept as a board and drawn on with the board's page, but
// lives here: its list, making one, and writing it. /boards/{board} sends one here.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('presentations', [PresentationController::class, 'index'])->name('presentations.index');
        Route::post('presentations', [PresentationController::class, 'store'])->middleware('throttle:30,1')->name('presentations.store');
    });

    Route::get('presentations/{board}', [PresentationController::class, 'show'])->name('presentations.show');
    Route::patch('boards/{board}/kind', [PresentationController::class, 'change'])->name('boards.kind');
});
