<?php

use App\Http\Controllers\Drive\DriveController;
use App\Http\Controllers\Drive\DriveFileController;
use App\Http\Controllers\Drive\DriveFolderController;
use App\Http\Controllers\Drive\DriveSelectionController;
use App\Http\Controllers\Drive\DriveShareController;
use App\Http\Controllers\Drive\DriveTrashController;
use App\Http\Controllers\Drive\DriveUploadLinkController;
use App\Http\Controllers\Drive\DriveZipController;
use App\Http\Controllers\Drive\MediaController;
use App\Http\Controllers\Drive\MediaEditController;
use App\Http\Controllers\Drive\PdfExtractController;
use App\Http\Controllers\Drive\PhotoCutoutController;
use App\Http\Controllers\Drive\PhotoEditController;
use App\Http\Controllers\Drive\SheetController;
use App\Http\Controllers\Drive\TranscriptController;
use App\Http\Controllers\ShareEmailController;
use Illuminate\Support\Facades\Route;

// A user's private file store, and each project's. Every file is streamed back
// only to whoever may see it.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        // The Media editor app: the space's videos, sounds and photos to edit
        Route::get('media', [MediaController::class, 'index'])->name('media.index');

        Route::prefix('drive')->name('drive.')->group(function () {
            Route::get('/', [DriveController::class, 'index'])->name('index');
            Route::get('pick', [DriveController::class, 'pick'])->name('pick');
            // What was deleted, waiting before its bytes go
            Route::get('trash', [DriveTrashController::class, 'index'])->name('trash.index');
            Route::delete('trash', [DriveTrashController::class, 'empty'])->name('trash.empty');
            // A folder, or the whole Drive, as one zip
            Route::get('zip', [DriveZipController::class, 'show'])
                ->middleware('throttle:10,1')
                ->name('zip');
            // Several files and folders at once (#138)
            Route::prefix('selection')->name('selection.')->middleware('throttle:60,1')->group(function () {
                Route::post('move', [DriveSelectionController::class, 'move'])->name('move');
                Route::post('trash', [DriveSelectionController::class, 'trash'])->name('trash');
                Route::post('restore', [DriveSelectionController::class, 'restore'])->name('restore');
                Route::post('forever', [DriveSelectionController::class, 'forever'])->name('forever');
                Route::post('undo', [DriveSelectionController::class, 'undo'])->name('undo');
                Route::post('zip', [DriveSelectionController::class, 'zip'])->name('zip');
            });

            // Before the resource: "check" is no file
            Route::post('files/check', [DriveFileController::class, 'check'])->middleware('throttle:120,1')->name('files.check');
            Route::resource('files', DriveFileController::class)->only(['store']);
            Route::resource('folders', DriveFolderController::class)->only(['store']);
            Route::post('photo-edits', [PhotoEditController::class, 'store'])->name('photo-edits.store');
            // A picture a photo's layer is made of: uploaded, copied out, filled, a mask
            Route::post('photo-parts', [PhotoEditController::class, 'part'])->middleware('throttle:120,1')->name('photo-parts.store');
            // A media editor's edit, made into the Drive of wherever the page is
            Route::post('media-edits', [MediaEditController::class, 'store'])->middleware('throttle:20,1')->name('media-edits.store');
        });
    });

    // A video, sound or photo in its editor, on a page of its own: whose it is says where back is
    Route::get('media/{file}', [MediaController::class, 'edit'])->name('media.edit');

    Route::prefix('drive')->name('drive.')->group(function () {
        // What to keep of a photo, for the photo editor's "Remove background": asked again while the card is taken
        Route::post('photo-cutouts', PhotoCutoutController::class)->middleware('throttle:60,1')->name('photo-cutouts');
        Route::resource('files', DriveFileController::class)->only(['show', 'update', 'destroy']);
        // Shared with anyone who has its link, for a while or with no end
        Route::post('files/{file}/share', [DriveShareController::class, 'store'])->name('files.share.store');
        Route::delete('files/{file}/share', [DriveShareController::class, 'destroy'])->name('files.share.destroy');
        // Sent by email, attached or by its link, from a mail server of theirs
        Route::get('files/{file}/email', [ShareEmailController::class, 'fileSenders'])->name('files.email.senders');
        Route::post('files/{file}/email', [ShareEmailController::class, 'file'])->middleware('throttle:10,1')->name('files.email.send');
        Route::get('files/{file}/original', [PhotoEditController::class, 'original'])->name('files.original');
        // The photo editor's picture put in the place of the one opened
        Route::post('files/{file}/photo-edit', [PhotoEditController::class, 'replace'])->name('files.photo-edit');
        // The media editor: where an edit starts, what a video or sound is, its frames or wave, an edit being made
        Route::get('files/{file}/media', [MediaEditController::class, 'original'])->name('files.media');
        Route::get('files/{file}/media-info', [MediaEditController::class, 'info'])->name('files.media-info');
        Route::get('files/{file}/frames', [MediaEditController::class, 'frames'])->middleware('throttle:120,1')->name('files.frames');
        Route::get('files/{file}/wave', [MediaEditController::class, 'wave'])->middleware('throttle:120,1')->name('files.wave');
        Route::get('files/{file}/poster', [MediaEditController::class, 'poster'])->name('files.poster');
        Route::get('files/{file}/thumb', [DriveFileController::class, 'thumb'])->name('files.thumb');
        Route::get('media-edits/{render}', [MediaEditController::class, 'show'])->name('media-edits.show');
        // A digital PDF's own text and the pictures it holds (#77)
        Route::get('files/{file}/pdf', [PdfExtractController::class, 'show'])->name('files.pdf.show');
        Route::post('files/{file}/pdf', [PdfExtractController::class, 'store'])->middleware('throttle:20,1')->name('files.pdf.store');
        Route::get('files/{file}/pdf/pictures/{n}', [PdfExtractController::class, 'picture'])->whereNumber('n')->name('files.pdf.picture');
        Route::post('files/{file}/pdf/pictures', [PdfExtractController::class, 'keepPictures'])->middleware('throttle:10,1')->name('files.pdf.pictures.store');
        // A spreadsheet: its sheets, a sheet's rows, its pictures, edits to it
        Route::get('files/{file}/sheet', [SheetController::class, 'show'])->name('files.sheet.show');
        Route::post('files/{file}/sheet', [SheetController::class, 'update'])->middleware('throttle:240,1')->name('files.sheet.update');
        Route::get('files/{file}/sheet/pictures/{name}', [SheetController::class, 'picture'])->name('files.sheet.picture');
        Route::get('files/{file}/sheet/{sheet}', [SheetController::class, 'rows'])->name('files.sheet.rows');
        // A recording's words (#76)
        Route::get('files/{file}/transcript', [TranscriptController::class, 'show'])->name('files.transcript.show');
        Route::post('files/{file}/transcript', [TranscriptController::class, 'store'])
            ->middleware('throttle:20,1')
            ->name('files.transcript.store');
        Route::get('files/{file}/transcript/runs/{run}', [TranscriptController::class, 'run'])->name('files.transcript.run');
        Route::patch('files/{file}/transcript', [TranscriptController::class, 'update'])
            ->middleware('throttle:60,1')
            ->name('files.transcript.update');
        Route::post('files/{file}/transcript/note', [TranscriptController::class, 'note'])->name('files.transcript.note');
        Route::get('files/{file}/transcript/text', [TranscriptController::class, 'text'])->name('files.transcript.text');
        // A link that opens it without signing in, for a little while: a slicer fetching a design (#96)
        Route::get('files/{file}/link', [DriveFileController::class, 'link'])
            ->middleware('throttle:30,1')
            ->name('files.link');
        Route::resource('folders', DriveFolderController::class)->only(['update', 'destroy']);
        Route::post('trash/{file}/restore', [DriveTrashController::class, 'restore'])->withTrashed()->name('trash.restore');
        Route::delete('trash/{file}', [DriveTrashController::class, 'forever'])->withTrashed()->name('trash.forever');
    });
});

// One file, for the renderer drawing a board (App\Support\Board\BoardRender): no
// session, only a signed link that runs out in minutes. It may end in the file's
// name, which a slicer reads its format from.
Route::get('drive/files/{file}/signed/{name?}', [DriveFileController::class, 'signed'])
    ->middleware('signed:relative')
    ->name('drive.files.signed');

// One file, from an agent's own disk through a link from the request-upload MCP
// tool; the controller checks the signature itself, to answer in JSON
Route::post('drive/upload', DriveUploadLinkController::class)
    ->middleware('throttle:mcp')
    ->name('drive.upload-link');

// A Drive file shared with anyone who has its link: read without signing in,
// while the link lasts
Route::get('shared/files/{token}', [DriveShareController::class, 'show'])
    ->middleware('throttle:120,1')
    ->name('drive.files.public');
