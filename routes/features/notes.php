<?php

use App\Http\Controllers\Note\NoteController;
use App\Http\Controllers\Note\NoteCopyController;
use App\Http\Controllers\Note\NoteExportController;
use App\Http\Controllers\Note\NoteFolderController;
use App\Http\Controllers\Note\NoteMarkdownController;
use App\Http\Controllers\Note\NotePdfController;
use App\Http\Controllers\Note\NotePdfMarginsController;
use App\Http\Controllers\Note\NoteShareController;
use App\Http\Controllers\Note\NoteTextController;
use App\Http\Controllers\Note\NoteValueController;
use App\Http\Controllers\Note\NoteValueNamesController;
use App\Http\Controllers\Note\NoteVersionController;
use App\Http\Controllers\Note\NoteWordController;
use App\Http\Controllers\Note\PageLinkController;
use App\Http\Controllers\Note\PlotController;
use App\Http\Controllers\Note\QuizScoreController;
use App\Http\Controllers\Note\SyncedBlockController;
use App\Http\Controllers\Note\TableViewController;
use App\Http\Controllers\ShareEmailController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::resource('notes', NoteController::class)->only(['index', 'store']);
        Route::resource('note-folders', NoteFolderController::class)->only(['store']);
        // A folder's notes in an order to read them in
        Route::put('notes-order', [NoteController::class, 'order'])->name('notes.order');
        // A folder of notes, or all of them, as Markdown files in a zip; each
        // pictures its diagrams in a browser on the server
        Route::get('notes-export', [NoteExportController::class, 'show'])
            ->middleware('throttle:6,1')
            ->name('notes.export');
    });

    Route::resource('notes', NoteController::class)->only(['show', 'update', 'destroy']);
    // Shared with anyone who has its link, or no longer
    Route::post('notes/{note}/share', [NoteShareController::class, 'store'])->name('notes.share.store');
    Route::delete('notes/{note}/share', [NoteShareController::class, 'destroy'])->name('notes.share.destroy');
    // Its link sent by email, from a mail server of theirs
    Route::get('notes/{note}/email', [ShareEmailController::class, 'noteSenders'])->name('notes.email.senders');
    Route::post('notes/{note}/email', [ShareEmailController::class, 'note'])->middleware('throttle:10,1')->name('notes.email.send');
    // Its PDF's own header and footer, kept for everyone
    Route::put('notes/{note}/pdf-margins', NotePdfMarginsController::class)->name('notes.pdf-margins');
    // What its live values, {{ … }}, come to now
    Route::post('notes/{note}/values', NoteValueController::class)->name('notes.values');
    // What they can name: the owner's tables and trips, and the functions
    Route::get('notes/{note}/value-names', NoteValueNamesController::class)->name('notes.value-names');
    // Its links to other pages, [[ … ]]: what there is to link to, what each
    // points at now, and the notes that link here
    Route::get('notes/{note}/page-links/pick', [PageLinkController::class, 'pick'])->name('notes.page-links.pick');
    Route::post('notes/{note}/page-links', [PageLinkController::class, 'show'])->name('notes.page-links.show');
    Route::get('notes/{note}/linked-from', [PageLinkController::class, 'linkedFrom'])->name('notes.linked-from');
    // Words shown in several notes (SyncedBlocks): those there are to show in
    // this one, and a new one made of some of its blocks
    Route::get('notes/{note}/synced-blocks', [SyncedBlockController::class, 'index'])->name('notes.synced-blocks.index');
    Route::post('notes/{note}/synced-blocks', [SyncedBlockController::class, 'store'])->name('notes.synced-blocks.store');
    // What one says and the notes it is in; unsynced in all of them; deleted,
    // once it is in none
    Route::get('synced-blocks/{synced}', [SyncedBlockController::class, 'show'])->name('synced-blocks.show');
    Route::post('synced-blocks/{synced}/unsync', [SyncedBlockController::class, 'unsync'])->name('synced-blocks.unsync');
    Route::delete('synced-blocks/{synced}', [SyncedBlockController::class, 'destroy'])->name('synced-blocks.destroy');
    // The same of a board, a table or a trip: the notes that link to it
    Route::get('pages/{kind}/{ref}/linked-from', [PageLinkController::class, 'linkedFromPage'])->name('pages.linked-from');
    // Someone's own best at the note's quizzes, ```quiz
    Route::get('notes/{note}/quiz-scores', [QuizScoreController::class, 'index'])->name('notes.quiz-scores.index');
    Route::post('notes/{note}/quiz-scores', [QuizScoreController::class, 'store'])->name('notes.quiz-scores.store');
    // The columns of a table that a graph in the note draws
    Route::get('notes/{note}/plot-table', [PlotController::class, 'table'])->name('notes.plot-table');
    // A table the note shows (#82), as a table, gallery, board, calendar, chart or map
    Route::get('notes/{note}/table-view', [TableViewController::class, 'show'])->name('notes.table-view');
    // Each one holds a browser on the server for a few seconds
    Route::get('notes/{note}/pdf', [NotePdfController::class, 'show'])
        ->middleware('throttle:10,1')
        ->name('notes.pdf');
    // As plain text, to read anywhere
    Route::get('notes/{note}/text', [NoteTextController::class, 'show'])
        ->middleware('throttle:30,1')
        ->name('notes.text');
    // As Markdown: a file, or a zip with its pictures. One with diagrams holds
    // a browser on the server while each is pictured
    Route::get('notes/{note}/markdown', [NoteMarkdownController::class, 'show'])
        ->middleware('throttle:10,1')
        ->name('notes.markdown');
    // A copy of it, beside it, opened
    Route::post('notes/{note}/copy', [NoteCopyController::class, 'store'])
        ->middleware('throttle:30,1')
        ->name('notes.copy');
    // As Word, made as the Markdown is, its pictures inside it
    Route::get('notes/{note}/word', [NoteWordController::class, 'show'])
        ->middleware('throttle:10,1')
        ->name('notes.word');
    Route::scopeBindings()->group(function () {
        Route::resource('notes.versions', NoteVersionController::class)
            ->only(['index', 'store', 'update', 'destroy']);
        Route::post('notes/{note}/versions/{version}/restore', [NoteVersionController::class, 'restore'])
            ->name('notes.versions.restore');
    });
    Route::resource('note-folders', NoteFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['note-folders' => 'folder']);
});

// A note shared with anyone who has its link, and the Drive files it shows:
// read without signing in
Route::middleware('throttle:120,1')->group(function () {
    Route::get('shared/notes/{token}', [NoteShareController::class, 'show'])->name('notes.public');
    Route::get('shared/notes/{token}/files/{file}', [NoteShareController::class, 'file'])->name('notes.public.file');
});
