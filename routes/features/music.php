<?php

use App\Http\Controllers\Music\SongController;
use App\Http\Controllers\Music\SongFolderController;
use App\Http\Controllers\Music\SongPatternController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    // Your own at /songs, a project's at /p/{project}/songs
    Route::owned(function () {
        Route::get('songs/pick', [SongController::class, 'pick'])->name('songs.pick');
        Route::resource('songs', SongController::class)->only(['index', 'store']);
        Route::resource('song-folders', SongFolderController::class)->only(['store']);
        // Ways to strum, pick or play a bass, saved by name
        Route::get('song-patterns', [SongPatternController::class, 'index'])->name('song-patterns.index');
        Route::post('song-patterns', [SongPatternController::class, 'store'])->name('song-patterns.store');
    });

    Route::delete('song-patterns/{pattern}', [SongPatternController::class, 'destroy'])->name('song-patterns.destroy');

    Route::resource('songs', SongController::class)->only(['show', 'update', 'destroy']);
    // What it holds, for a note's block to play
    Route::get('songs/{song}/content', [SongController::class, 'content'])->name('songs.content');
    Route::resource('song-folders', SongFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['song-folders' => 'folder']);
});
