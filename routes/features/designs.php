<?php

use App\Http\Controllers\Design\DesignController;
use App\Http\Controllers\Design\DesignFolderController;
use App\Http\Controllers\Design\DesignRenderController;
use App\Http\Controllers\Design\OpenScadController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    // Your own at /designs, a project's at /p/{project}/designs
    Route::owned(function () {
        Route::get('designs/pick', [DesignController::class, 'pick'])->name('designs.pick');
        Route::resource('designs', DesignController::class)->only(['index', 'store']);
        Route::resource('design-folders', DesignFolderController::class)->only(['store']);
    });

    // OpenSCAD read into a design's text, to look at before it is made one
    Route::post('designs/openscad', [OpenScadController::class, 'read'])->name('designs.openscad');

    // Whether designs open on their text, for this person
    Route::put('designs/code', [DesignController::class, 'code'])->name('designs.code');
    Route::resource('designs', DesignController::class)->only(['show', 'update', 'destroy']);
    Route::get('designs/{design}/source', [DesignController::class, 'source'])->name('designs.source');
    Route::resource('design-folders', DesignFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['design-folders' => 'folder']);
});

// The design drawn for the renderer (App\Support\Design\DesignRender), which is
// signed in as nobody: the signed link is all the leave it has, and it runs out
Route::get('designs/{design}/render', [DesignRenderController::class, 'page'])
    ->middleware('signed:relative')
    ->name('designs.render');
