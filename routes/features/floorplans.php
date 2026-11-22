<?php

use App\Http\Controllers\Board\FloorPlanController;
use App\Http\Controllers\Board\HouseViewsController;
use App\Http\Controllers\Board\RoomTypeController;
use Illuminate\Support\Facades\Route;

// Houses drawn to scale (#140). Each is kept as a board and drawn on with the
// board's page at /floor-plans/{board}, and shown in 3D at /houses/{board}.
// /boards/{board} sends one here.
Route::middleware(['auth', 'verified'])->group(function () {
    Route::owned(function () {
        Route::get('floor-plans', [FloorPlanController::class, 'index'])->name('floorplans.index');
        Route::post('floor-plans', [FloorPlanController::class, 'store'])->middleware('throttle:30,1')->name('floorplans.store');
        Route::get('houses', [FloorPlanController::class, 'houses'])->name('houses.index');
    });

    Route::get('floor-plans/{board}', [FloorPlanController::class, 'show'])->name('floorplans.show');
    Route::patch('floor-plans/{board}', [FloorPlanController::class, 'update'])->name('floorplans.update');
    Route::get('houses/{board}', [FloorPlanController::class, 'house'])->name('houses.show');

    // Room types (#187): rooms kept to put on any plan, as copies or
    // following the type; renamed and deleted as board-shapes are
    Route::get('boards/{board}/room-types', [RoomTypeController::class, 'index'])->name('boards.room-types.index');
    Route::post('boards/{board}/room-types', [RoomTypeController::class, 'store'])->middleware('throttle:30,1')->name('boards.room-types.store');
    Route::put('room-types/{boardShape}', [RoomTypeController::class, 'update'])->middleware('throttle:60,1')->name('room-types.update');
});

// A house pictured from several sides for the server's browser
// (App\Support\FloorPlan\HouseViews), signed in as nobody: the signed link is
// all the leave it has, and it runs out
Route::get('houses/{board}/views', [HouseViewsController::class, 'page'])
    ->middleware('signed:relative')
    ->name('houses.views');
