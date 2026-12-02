<?php

use App\Http\Controllers\DownloadController;
use Illuminate\Support\Facades\Route;

// The Downloader (#185, #199): a video or a post's photos from a link, downloaded into one's own Drive
Route::middleware(['auth', 'verified'])->prefix('downloads')->name('downloads.')->group(function () {
    Route::get('/', [DownloadController::class, 'page'])->name('index');
    Route::get('list', [DownloadController::class, 'index'])->name('list');
    Route::post('{download}/stop', [DownloadController::class, 'stop'])->name('stop');
    Route::delete('{download}', [DownloadController::class, 'destroy'])->name('destroy');

    Route::middleware('throttle:30,1')->group(function () {
        Route::post('look', [DownloadController::class, 'look'])->name('look');
        Route::post('/', [DownloadController::class, 'store'])->name('store');
    });
});
