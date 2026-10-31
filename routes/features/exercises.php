<?php

use App\Http\Controllers\Exercise\ExerciseAttemptController;
use App\Http\Controllers\Exercise\ExerciseController;
use App\Http\Controllers\Exercise\ExerciseFolderController;
use App\Http\Controllers\Exercise\SharedExerciseController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    // Your own at /exercises, a project's at /p/{project}/exercises
    Route::owned(function () {
        Route::get('exercises/pick', [ExerciseController::class, 'pick'])->name('exercises.pick');
        Route::resource('exercises', ExerciseController::class)->only(['index', 'store']);
        Route::resource('exercise-folders', ExerciseFolderController::class)->only(['store']);
    });

    Route::resource('exercises', ExerciseController::class)->only(['show', 'update', 'destroy']);
    Route::resource('exercise-folders', ExerciseFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['exercise-folders' => 'folder']);

    Route::prefix('exercises/{exercise}')->name('exercises.')->group(function () {
        // Done somewhere other than its page: a note's block
        Route::get('doing', [ExerciseController::class, 'doing'])->name('doing');
        // How everyone did, for its owners and editors
        Route::get('results', [ExerciseController::class, 'results'])->name('results');

        // A try: started, answered a question at a time, handed in
        Route::post('attempts', [ExerciseAttemptController::class, 'store'])->name('attempts.store');
        Route::put('attempts/{attempt}/answers/{question}', [ExerciseAttemptController::class, 'answer'])
            ->whereNumber('attempt')->name('attempts.answer');
        Route::post('attempts/{attempt}/finish', [ExerciseAttemptController::class, 'finish'])
            ->whereNumber('attempt')->name('attempts.finish');
    });
});

// An exercise in a note shared with anyone who has its link: done without
// signing in, nothing kept
Route::middleware('throttle:120,1')->group(function () {
    Route::get('shared/notes/{token}/exercises/{exercise}', [SharedExerciseController::class, 'show'])->name('notes.public.exercises.show');
    Route::post('shared/notes/{token}/exercises/{exercise}/check', [SharedExerciseController::class, 'check'])->name('notes.public.exercises.check');
});
