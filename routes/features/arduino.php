<?php

use App\Http\Controllers\Board\ArduinoController;
use Illuminate\Support\Facades\Route;

// Arduino sketches compiled for the board simulator (#105), which runs them in the browser. Its own
// throttle key ("arduino"): unnamed, every throttled route a person uses counts against one key
Route::middleware(['auth', 'verified', 'throttle:20,1,arduino'])->group(function () {
    Route::post('arduino/compile', [ArduinoController::class, 'compile'])->name('arduino.compile');
    // The Arduino library list, by words: what a thing's sketch can use (#169)
    Route::get('arduino/libraries', [ArduinoController::class, 'libraries'])->name('arduino.libraries');
});
