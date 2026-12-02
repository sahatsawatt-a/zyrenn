<?php

use App\Http\Controllers\Graphic\BrandKitController;
use App\Http\Controllers\Graphic\GraphicController;
use App\Http\Controllers\Graphic\GraphicRenderController;
use Illuminate\Support\Facades\Route;

// Graphics, the Media app's designs (made as Canva makes them), and each
// space's brand kit. Before the Drive's routes: `media/{file}` would take
// `media/graphics` for a file.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('media/graphics', [GraphicController::class, 'index'])->name('graphics.index');
        Route::post('media/graphics', [GraphicController::class, 'store'])->middleware('throttle:60,1')->name('graphics.store');
        Route::get('brand-kit', [BrandKitController::class, 'show'])->name('brand-kit.show');
        Route::put('brand-kit', [BrandKitController::class, 'update'])->name('brand-kit.update');
    });

    Route::get('media/graphics/{graphic}', [GraphicController::class, 'show'])->name('graphics.show');
    Route::patch('media/graphics/{graphic}', [GraphicController::class, 'update'])->name('graphics.update');
    Route::delete('media/graphics/{graphic}', [GraphicController::class, 'destroy'])->name('graphics.destroy');
    Route::get('media/graphics/{graphic}/preview', [GraphicController::class, 'preview'])->name('graphics.preview');
});

// The graphic drawn for the renderer (App\Support\Graphic\GraphicRender), which is
// signed in as nobody: the signed link is all the leave it has, and it runs out
Route::get('media/graphics/{graphic}/render', [GraphicRenderController::class, 'page'])
    ->middleware('signed:relative')
    ->name('graphics.render');
