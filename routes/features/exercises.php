<?php

use App\Http\Controllers\Exercise\ExerciseAttemptController;
use App\Http\Controllers\Exercise\ExerciseController;
use App\Http\Controllers\Exercise\ExerciseFolderController;
use App\Http\Controllers\Exercise\ExerciseFolderShareController;
use App\Http\Controllers\Exercise\ExerciseFormulaCheckController;
use App\Http\Controllers\Exercise\ExerciseRegradeController;
use App\Http\Controllers\Exercise\ExerciseShareController;
use App\Http\Controllers\Exercise\RobotGradeController;
use App\Http\Controllers\Exercise\SharedExerciseController;
use App\Http\Controllers\ShareEmailController;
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

    // A folder's public link, switched on and off by them
    Route::prefix('exercise-folders/{folder}')->name('exercise-folders.share.')->group(function () {
        Route::post('share', [ExerciseFolderShareController::class, 'store'])->name('store');
        Route::put('share', [ExerciseFolderShareController::class, 'update'])->name('update');
        Route::delete('share', [ExerciseFolderShareController::class, 'destroy'])->name('destroy');
        // Its link sent by email, from a mail server of theirs
        Route::get('email', [ShareEmailController::class, 'folderSenders'])->name('email.senders');
        Route::post('email', [ShareEmailController::class, 'folder'])->middleware('throttle:10,1')->name('email.send');
    });

    Route::prefix('exercises/{exercise}')->name('exercises.')->group(function () {
        // Done somewhere other than its page: a note's block
        Route::get('doing', [ExerciseController::class, 'doing'])->name('doing');
        // How everyone did, for its owners and editors
        Route::get('results', [ExerciseController::class, 'results'])->name('results');
        Route::get('results.csv', [ExerciseController::class, 'resultsCsv'])->name('results.csv');
        // Tries marked again after an answer is fixed: a preview, the regrade, undone
        Route::get('regrade', [ExerciseRegradeController::class, 'preview'])->name('regrade.preview');
        Route::post('regrade', [ExerciseRegradeController::class, 'store'])->name('regrade.store');
        Route::get('regrades', [ExerciseRegradeController::class, 'index'])->name('regrades.index');
        Route::delete('regrades/{run}', [ExerciseRegradeController::class, 'destroy'])
            ->where('run', '[a-z0-9]{8}')->name('regrades.destroy');
        // A question as it would come out, for its writer
        Route::post('preview', [ExerciseController::class, 'preview'])->name('preview');
        // Words being written, drawn, for under what they type
        Route::post('words', [ExerciseController::class, 'words'])->name('words');
        // A formula being written, worked out on one draw of its values
        Route::post('formula-check', ExerciseFormulaCheckController::class)
            ->middleware('throttle:240,1')->name('formula-check');
        // Its public link, switched on and off by them
        Route::post('share', [ExerciseShareController::class, 'store'])->name('share.store');
        Route::delete('share', [ExerciseShareController::class, 'destroy'])->name('share.destroy');
        // Its link sent by email, from a mail server of theirs
        Route::get('email', [ShareEmailController::class, 'exerciseSenders'])->name('email.senders');
        Route::post('email', [ShareEmailController::class, 'exercise'])->middleware('throttle:10,1')->name('email.send');

        // A try: started, answered a question at a time, handed in
        Route::post('attempts', [ExerciseAttemptController::class, 'store'])->name('attempts.store');
        Route::put('attempts/{attempt}/answers/{question}', [ExerciseAttemptController::class, 'answer'])
            ->whereNumber('attempt')->name('attempts.answer');
        // A robot question's programs, as the server judges them
        Route::get('attempts/{attempt}/answers/{question}/tries', [ExerciseAttemptController::class, 'tries'])
            ->whereNumber('attempt')->name('attempts.tries');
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

// A folder of exercises shared by one link: the page of what it holds
Route::get('shared/exercise-folders/{token}', [ExerciseFolderShareController::class, 'show'])
    ->middleware('throttle:120,1')->name('exercise-folders.public');

// An exercise shared with anyone who has its link, its own or its folder's:
// done signed in, or as a guest by a name kept on their browser, each try kept
// for its owners
Route::middleware('throttle:120,1')->prefix('shared/exercises/{token}')->name('exercises.public')->group(function () {
    Route::get('/', [ExerciseShareController::class, 'show']);
    Route::get('doing', [ExerciseShareController::class, 'doing'])->name('.doing');
    Route::post('guest', [ExerciseShareController::class, 'guest'])->name('.guest');
    Route::get('sign-in', [ExerciseShareController::class, 'signIn'])->name('.sign-in');
    Route::get('files/{file}', [ExerciseShareController::class, 'file'])->name('.file');
    Route::post('attempts', [ExerciseShareController::class, 'start'])->name('.attempts.store');
    Route::put('attempts/{attempt}/answers/{question}', [ExerciseShareController::class, 'answer'])
        ->whereNumber('attempt')->name('.attempts.answer');
    Route::get('attempts/{attempt}/answers/{question}/tries', [ExerciseShareController::class, 'tries'])
        ->whereNumber('attempt')->name('.attempts.tries');
    Route::post('attempts/{attempt}/finish', [ExerciseShareController::class, 'finish'])
        ->whereNumber('attempt')->name('.attempts.finish');
});

// The page the server's own browser opens to judge a robot program
// (GradeRobotTry), by a single-use token: no one else's to open
Route::get('robots/grade/{token}', [RobotGradeController::class, 'show'])
    ->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:60,1')->name('robots.grade');
