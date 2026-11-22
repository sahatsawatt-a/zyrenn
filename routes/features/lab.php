<?php

use App\Http\Controllers\LabController;
use App\Http\Controllers\LabVideoController;
use App\Http\Controllers\LabVoiceController;
use Illuminate\Support\Facades\Route;

// The Lab (#79): the models on this machine tried plainly, keeping nothing
Route::middleware(['auth', 'verified'])->prefix('lab')->name('lab.')->group(function () {
    Route::get('/', [LabController::class, 'index'])->name('index');
    Route::get('documents', [LabController::class, 'documents'])->name('documents');
    Route::get('documents/pages/{page}', [LabController::class, 'documentsPage'])->where('page', '[A-Za-z0-9\-]+')->name('documents.page');
    // Voice (#83, #87): text-to-speech tried plainly, and a voice of one's own
    Route::get('voice', [LabVoiceController::class, 'index'])->name('voice');
    Route::post('voice/voices', [LabVoiceController::class, 'store'])->name('voice.store');
    Route::get('voice/voices/{voice:ref_id}', [LabVoiceController::class, 'show'])->name('voice.show');
    Route::patch('voice/voices/{voice:ref_id}', [LabVoiceController::class, 'update'])->name('voice.update');
    Route::delete('voice/voices/{voice:ref_id}', [LabVoiceController::class, 'destroy'])->name('voice.destroy');
    Route::delete('voice/voices/{voice:ref_id}/takes/{n}', [LabVoiceController::class, 'forget'])->whereNumber('n')->name('voice.forget');
    Route::post('voice/voices/{voice:ref_id}/train', [LabVoiceController::class, 'train'])->name('voice.train');
    Route::post('voice/voices/{voice:ref_id}/stop', [LabVoiceController::class, 'stop'])->name('voice.stop');
    // Videos (#185): a video from a link downloaded into one's Drive
    Route::get('videos', [LabVideoController::class, 'index'])->name('videos');
    Route::post('videos/{download}/stop', [LabVideoController::class, 'stop'])->name('videos.stop');
    Route::delete('videos/{download}', [LabVideoController::class, 'destroy'])->name('videos.destroy');
    // A digital PDF taken apart (#77): one of its pictures, from the reader's short-lived copy
    Route::get('pdf/{extract}/pictures/{n}', [LabController::class, 'pdfPicture'])->where('extract', '[0-9a-f]{32}')->whereNumber('n')->name('pdf.picture');
    Route::get('documents/pages/{page}/picture', [LabController::class, 'documentsPicture'])->where('page', '[A-Za-z0-9\-]+')->name('documents.picture');

    Route::middleware('throttle:30,1')->group(function () {
        Route::post('pictures', [LabController::class, 'pictures'])->name('pictures');
        Route::post('speech', [LabController::class, 'speech'])->name('speech');
        Route::post('text', [LabController::class, 'text'])->name('text');
        Route::post('documents/read', [LabController::class, 'documentsRead'])->name('documents.read');
        Route::post('pdf', [LabController::class, 'pdf'])->name('pdf');
        Route::post('videos/look', [LabVideoController::class, 'look'])->name('videos.look');
        Route::post('videos', [LabVideoController::class, 'store'])->name('videos.store');
        Route::post('voice/speak', [LabVoiceController::class, 'speak'])->name('voice.speak');
        Route::post('voice/voices/{voice:ref_id}/takes', [LabVoiceController::class, 'record'])->name('voice.record');
    });
});
