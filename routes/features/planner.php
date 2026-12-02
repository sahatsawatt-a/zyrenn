<?php

use App\Http\Controllers\Planner\PostController;
use Illuminate\Support\Facades\Route;

// A project's content planner (#198): posts planned for social media. A
// project's alone, as its inbox is: one's own space has no customers.
Route::middleware(['auth', 'verified'])->prefix('p/{project}')->name('projects.')->group(function () {
    Route::get('planner', [PostController::class, 'index'])->name('planner.index');
    Route::post('planner/posts', [PostController::class, 'store'])->name('planner.posts.store');

    Route::scopeBindings()->group(function () {
        Route::patch('planner/posts/{post}', [PostController::class, 'update'])->name('planner.posts.update');
        Route::put('planner/posts/{post}/status', [PostController::class, 'status'])->name('planner.posts.status');
        Route::post('planner/posts/{post}/publish', [PostController::class, 'publish'])->name('planner.posts.publish');
        Route::post('planner/posts/{post}/write', [PostController::class, 'write'])->name('planner.posts.write');
        Route::delete('planner/posts/{post}', [PostController::class, 'destroy'])->name('planner.posts.destroy');
    });
});
