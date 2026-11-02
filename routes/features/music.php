<?php

use App\Http\Controllers\Music\SongController;
use App\Http\Controllers\Music\SongFolderController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    // Your own at /songs, a project's at /p/{project}/songs
    Route::owned(function () {
        Route::get('songs/pick', [SongController::class, 'pick'])->name('songs.pick');
        Route::resource('songs', SongController::class)->only(['index', 'store']);
        Route::resource('song-folders', SongFolderController::class)->only(['store']);
    });

    Route::resource('songs', SongController::class)->only(['show', 'update', 'destroy']);
    // What it holds, for a note's block to play
    Route::get('songs/{song}/content', [SongController::class, 'content'])->name('songs.content');
    Route::resource('song-folders', SongFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['song-folders' => 'folder']);
});
