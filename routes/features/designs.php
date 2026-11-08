<?php

use App\Http\Controllers\Design\DesignBillController;
use App\Http\Controllers\Design\DesignController;
use App\Http\Controllers\Design\DesignFolderController;
use App\Http\Controllers\Design\DesignProgramController;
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
    // A robot's program as blocks, kept with it (#153)
    Route::get('designs/{design}/program', [DesignProgramController::class, 'show'])->name('designs.program.show');
    Route::patch('designs/{design}/program', [DesignProgramController::class, 'update'])->name('designs.program.update');
    // Its bill of materials kept as a table (#151)
    Route::post('designs/{design}/bill', [DesignBillController::class, 'store'])->name('designs.bill');
    Route::resource('design-folders', DesignFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['design-folders' => 'folder']);
});

// The design drawn for the renderer (App\Support\Design\DesignRender), which is
// signed in as nobody: the signed link is all the leave it has, and it runs out
Route::get('designs/{design}/render', [DesignRenderController::class, 'page'])
    ->middleware('signed:relative')
    ->name('designs.render');
