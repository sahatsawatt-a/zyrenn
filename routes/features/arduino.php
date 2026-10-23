<?php

use App\Http\Controllers\Board\ArduinoController;
use Illuminate\Support\Facades\Route;

// Arduino sketches compiled for the board simulator (#105), which runs them in the browser
Route::middleware(['auth', 'verified', 'throttle:20,1'])->group(function () {
    Route::post('arduino/compile', [ArduinoController::class, 'compile'])->name('arduino.compile');
});
