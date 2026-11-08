<?php

use App\Http\Controllers\Thing\ThingAlertController;
use App\Http\Controllers\Thing\ThingBrokerController;
use App\Http\Controllers\Thing\ThingController;
use App\Http\Controllers\Thing\ThingHistoryController;
use App\Http\Controllers\Thing\ThingMoveController;
use App\Http\Controllers\Thing\ThingSketchController;
use App\Http\Controllers\Thing\ThingTestController;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Support\Facades\Route;

// Things (#147): one's own at /things, a project's at /p/{project}/things
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('things', [ThingController::class, 'index'])->name('things.index');
        Route::post('things', [ThingController::class, 'store'])->name('things.store');
    });

    // One thing on its own page, whoever's it is (#178)
    Route::get('things/{thing}', [ThingController::class, 'show'])->name('things.show');
    Route::patch('things/{thing}', [ThingController::class, 'update'])->name('things.update');
    Route::delete('things/{thing}', [ThingController::class, 'destroy'])->name('things.destroy');
    // What is wired to it (#168): kept, or read off a Circuits drawing to look at first
    Route::put('things/{thing}/parts', [ThingController::class, 'parts'])->name('things.parts');
    Route::get('things/{thing}/from-circuit', [ThingController::class, 'fromCircuit'])->middleware('throttle:30,1')->name('things.from-circuit');
    // Its program (#169): made from its parts or an expert's own, kept as edited, compiled
    Route::get('things/{thing}/sketch', [ThingSketchController::class, 'show'])->name('things.sketch');
    Route::put('things/{thing}/sketch', [ThingSketchController::class, 'update'])->name('things.sketch.update');
    Route::post('things/{thing}/compile', [ThingSketchController::class, 'compile'])->middleware('throttle:10,1,things-compile')->name('things.compile');
    // ...and compiled to go onto its board over USB, its secret in it (#170)
    Route::post('things/{thing}/firmware', [ThingSketchController::class, 'firmware'])->middleware('throttle:10,1,things-firmware')->name('things.firmware');
    // Its controls (#172): an output moved for a time, and Stop all
    Route::post('things/{thing}/move', [ThingMoveController::class, 'move'])->middleware('throttle:120,1,things-move')->name('things.move');
    Route::post('things/{thing}/stop', [ThingMoveController::class, 'stop'])->name('things.stop');
    Route::get('things/{thing}/latest', [ThingMoveController::class, 'latest'])->name('things.latest');
    // Its readings kept for days, and its simple alerts (#173)
    Route::get('things/{thing}/history', [ThingHistoryController::class, 'show'])->name('things.history');
    Route::get('things/{thing}/history.csv', [ThingHistoryController::class, 'csv'])->name('things.history.csv');
    Route::put('things/{thing}/history', [ThingHistoryController::class, 'days'])->name('things.history.days');
    Route::get('things/{thing}/alerts', [ThingAlertController::class, 'index'])->name('things.alerts');
    Route::put('things/{thing}/alerts', [ThingAlertController::class, 'update'])->name('things.alerts.update');
    Route::post('things/{thing}/alerts/{alert}/workflow', [ThingAlertController::class, 'workflow'])->name('things.alerts.workflow');
    // Its guided part tests and their record (#171)
    Route::get('things/{thing}/tests', [ThingTestController::class, 'index'])->name('things.tests');
    Route::post('things/{thing}/tests', [ThingTestController::class, 'store'])->middleware('throttle:20,1,things-tests')->name('things.tests.store');
    Route::delete('things/{thing}/tests', [ThingTestController::class, 'destroy'])->name('things.tests.stop');
    Route::get('things/{thing}/secret', [ThingController::class, 'secret'])->middleware('throttle:30,1')->name('things.secret');
    Route::post('things/{thing}/secret', [ThingController::class, 'newSecret'])->middleware('throttle:10,1')->name('things.renew');
    // A page's login to the broker, for one thing
    Route::post('things/{thing}/token', [ThingController::class, 'token'])->middleware('throttle:60,1')->name('things.token');
});

// The MQTT broker (docker/mqtt) alone, with its key (ThingBrokerController):
// no session to carry a CSRF token in
Route::prefix('internal/things')->name('things.broker.')
    ->withoutMiddleware(PreventRequestForgery::class)
    ->group(function () {
        Route::post('auth', [ThingBrokerController::class, 'auth'])->name('auth');
        Route::post('heard', [ThingBrokerController::class, 'heard'])->name('heard');
        Route::post('seen', [ThingBrokerController::class, 'seen'])->name('seen');
    });
