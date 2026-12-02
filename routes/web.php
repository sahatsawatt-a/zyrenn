<?php

use App\Http\Controllers\Admin\ModelStoreController;
use App\Http\Controllers\Admin\ServerController;
use App\Http\Controllers\CollabController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\GuideController;
use App\Http\Controllers\LegalController;
use App\Http\Middleware\VerifyCollabSecret;
use App\Support\Live\Collab;
use Illuminate\Support\Facades\Route;

Route::inertia('/', 'Welcome')->name('home');

// What anyone may read without an account: how the app treats what it is
// given, its terms, and how to have what it holds deleted
Route::get('privacy', [LegalController::class, 'privacy'])->name('privacy');
Route::get('terms', [LegalController::class, 'terms'])->name('terms');
Route::get('data-deletion/{receipt?}', [LegalController::class, 'deletion'])->name('data-deletion');

// The build pages are served now, asked by a page back from sleep that may
// have missed being told of a new one (AppUpdated)
Route::get('version', fn () => response()->json(['build' => Collab::build()])->header('Cache-Control', 'no-store'))
    ->name('version');

// The system's parts as its admins changed them, for any page to draw with --
// the renderer's too, signed in as nobody: they are the app's, not anyone's
Route::get('system-parts', [ModelStoreController::class, 'served'])->name('system-parts');

Route::middleware(['auth', 'verified'])->group(function () {
    // Your own at /dashboard, a project's at /p/{project}/dashboard
    Route::owned(function () {
        Route::get('dashboard', DashboardController::class)->name('dashboard');
    });

    // How the app is used, a topic a page -- or a part of one: "notes/math"
    Route::get('guide/{topic?}', GuideController::class)->where('topic', '[a-z0-9-]+(/[a-z0-9-]+)?')->name('guide');

    // The collaboration server asks, with the browser's own cookie, who may open a shared note or board
    Route::get('collab/auth', [CollabController::class, 'auth'])->name('collab.auth');

    // How the app is served, for its admins: PHP-FPM's workers, and a slow
    // request seen holding up nothing else
    // The parts store is the Parts page now, for everyone
    Route::redirect('admin/models', '/parts')->name('admin.models.page');
    // The system's parts changed by its admins: a design opened in the builder, a drawing saved
    Route::prefix('admin/models')->name('admin.models.')->group(function () {
        Route::post('designs', [ModelStoreController::class, 'edit'])->name('edit');
        Route::delete('designs/{name}', [ModelStoreController::class, 'reset'])->where('name', '(system|model):[a-z0-9_]+')->name('reset');
        Route::put('art/{symbol}', [ModelStoreController::class, 'saveArt'])->where('symbol', '[a-z0-9_]+')->name('art.save');
        Route::delete('art/{symbol}', [ModelStoreController::class, 'resetArt'])->where('symbol', '[a-z0-9_]+')->name('art.reset');
    });
    Route::prefix('admin/server')->name('admin.server.')->group(function () {
        Route::get('/', [ServerController::class, 'page'])->name('page');
        Route::get('workers', [ServerController::class, 'workers'])->name('workers');
        Route::get('slow', [ServerController::class, 'slow'])->middleware('throttle:60,1')->name('slow');
        Route::get('quick', [ServerController::class, 'quick'])->name('quick');
        // The notice an update brings, shown to the admin who asks alone
        Route::post('update-notice', [ServerController::class, 'updateNotice'])->middleware('throttle:10,1')->name('update-notice');
        // Large files kept off the public address
        Route::put('public-files', [ServerController::class, 'publicFiles'])->name('public-files');
    });
    Route::inertia('template', 'template/TemplateSample')->name('template_sample');
});

// Loading and keeping shared documents, for the collaboration server alone
// (no CSRF token: see bootstrap/app.php)
Route::prefix('internal/collab')
    ->middleware(VerifyCollabSecret::class)
    ->group(function () {
        Route::get('{document}', [CollabController::class, 'show'])->name('collab.show');
        Route::put('{document}', [CollabController::class, 'update'])->name('collab.update');
    });

// ---------------------------------
//      Feature
// ---------------------------------
require __DIR__.'/features/notes.php';
require __DIR__.'/features/graphics.php';
require __DIR__.'/features/drive.php';
require __DIR__.'/features/boards.php';
require __DIR__.'/features/arduino.php';
require __DIR__.'/features/prototypes.php';
require __DIR__.'/features/tables.php';
require __DIR__.'/features/sheets.php';
require __DIR__.'/features/exercises.php';
require __DIR__.'/features/maps.php';
require __DIR__.'/features/designs.php';
require __DIR__.'/features/music.php';
require __DIR__.'/features/cad.php';
require __DIR__.'/features/circuits.php';
require __DIR__.'/features/things.php';
require __DIR__.'/features/presentations.php';
require __DIR__.'/features/floorplans.php';
require __DIR__.'/features/parts.php';
require __DIR__.'/features/chats.php';
require __DIR__.'/features/knowledge.php';
require __DIR__.'/features/agents.php';
require __DIR__.'/features/product.php';
require __DIR__.'/features/workflows.php';
require __DIR__.'/features/checks.php';
require __DIR__.'/hooks.php';
require __DIR__.'/features/projects.php';
require __DIR__.'/features/tickets.php';
require __DIR__.'/features/planner.php';
require __DIR__.'/features/links.php';
require __DIR__.'/features/lab.php';
require __DIR__.'/features/downloads.php';

// ---------------------------------
//      Demo
// ---------------------------------
require __DIR__.'/demo/web.php';

// ---------------------------------
//      Setting
// ---------------------------------
require __DIR__.'/settings.php';
