<?php

use App\Http\Controllers\Parts\PartController;
use Illuminate\Support\Facades\Route;

// Every electronic part in one place: what it is and is rated for, how it is
// drawn and how it looks in 3D -- read by anyone, changed in place by the
// app's admins. One page; the part shown is in its address.
Route::middleware(['auth', 'verified'])->group(function () {
    $name = '(system:)?[a-z0-9_]+';

    // A part, or a symbol and the parts that can be used as it: "symbol:resistor"
    Route::get('parts/{name?}', [PartController::class, 'page'])->where('name', '(system:|symbol:)?[a-z0-9_]+')->name('parts.index');
    Route::put('parts/{name}/data', [PartController::class, 'saveData'])->where('name', $name)->name('parts.data.save');
    Route::delete('parts/{name}/data', [PartController::class, 'resetData'])->where('name', $name)->name('parts.data.reset');
    Route::put('parts/{name}/model', [PartController::class, 'saveModel'])->where('name', $name)->name('parts.model.save');
    Route::delete('parts/{name}/model', [PartController::class, 'resetModel'])->where('name', $name)->name('parts.model.reset');
});
