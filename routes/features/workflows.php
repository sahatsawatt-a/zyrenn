<?php

use App\Http\Controllers\Workflow\CodeAdminController;
use App\Http\Controllers\Workflow\CronSaidController;
use App\Http\Controllers\Workflow\FormulaCheckController;
use App\Http\Controllers\Workflow\HtmlPreviewController;
use App\Http\Controllers\Workflow\WorkflowController;
use App\Http\Controllers\Workflow\WorkflowFolderController;
use App\Http\Controllers\Workflow\WorkflowRunController;
use App\Http\Controllers\Workflow\WorkflowServicesController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth', 'verified'])->group(function () {
    // Your own at /workflows, a project's at /p/{project}/workflows
    Route::owned(function () {
        Route::resource('workflows', WorkflowController::class)->only(['index', 'store']);
        Route::resource('workflow-folders', WorkflowFolderController::class)->only(['store']);
    });

    Route::resource('workflows', WorkflowController::class)->only(['show', 'update', 'destroy']);
    Route::post('workflows/{workflow}/publish', [WorkflowController::class, 'publish'])->name('workflows.publish');
    // What was published, and going back to it
    Route::get('workflows/{workflow}/versions', [WorkflowController::class, 'versions'])->name('workflows.versions');
    Route::post('workflows/{workflow}/versions/{number}/live', [WorkflowController::class, 'restoreLive'])->whereNumber('number')->name('workflows.versions.live');
    Route::post('workflows/{workflow}/versions/{number}/draft', [WorkflowController::class, 'restoreDraft'])->whereNumber('number')->name('workflows.versions.draft');
    Route::post('workflows/{workflow}/arrange', [WorkflowController::class, 'arrange'])->name('workflows.arrange');
    Route::patch('workflows/{workflow}/enabled', [WorkflowController::class, 'enable'])->name('workflows.enable');

    // A step's HTML as its test data fills it, beside its settings
    Route::post('workflows/{workflow}/html-preview', HtmlPreviewController::class)
        ->middleware('throttle:120,1')->name('workflows.html-preview');
    // A step's formula or template worked out on that test data, as it is written
    Route::post('workflows/{workflow}/formula-check', FormulaCheckController::class)
        ->middleware('throttle:240,1')->name('workflows.formula-check');
    // The services this person's step palette shows; null for every one
    Route::put('workflow-services', [WorkflowServicesController::class, 'update'])->name('workflows.services');
    // A schedule's cron line in words, with its next runs
    Route::get('workflow-schedule/said', CronSaidController::class)
        ->middleware('throttle:240,1')->name('workflows.cron-said');

    // Running it, and how its runs went
    Route::get('workflows/{workflow}/runs', [WorkflowRunController::class, 'index'])->name('workflows.runs.index');
    Route::post('workflows/{workflow}/runs', [WorkflowRunController::class, 'store'])
        ->middleware('throttle:30,1')->name('workflows.runs.store');
    // One step run alone, on what the steps before it last gave (#159)
    Route::post('workflows/{workflow}/runs/step', [WorkflowRunController::class, 'step'])
        ->middleware('throttle:30,1')->name('workflows.runs.step');
    Route::get('workflow-runs/{run}', [WorkflowRunController::class, 'show'])->name('workflow-runs.show');
    Route::post('workflow-runs/{run}/again', [WorkflowRunController::class, 'again'])
        ->middleware('throttle:30,1')->name('workflow-runs.again');
    Route::post('workflow-runs/{run}/cancel', [WorkflowRunController::class, 'cancel'])->name('workflow-runs.cancel');
    Route::post('workflow-runs/{run}/steps/{node}/answer', [WorkflowRunController::class, 'answer'])->name('workflow-runs.answer');
    Route::resource('workflow-folders', WorkflowFolderController::class)
        ->only(['update', 'destroy'])
        ->parameters(['workflow-folders' => 'folder']);

    // What "Run code" may use and how long it may run: the app's admins say
    Route::prefix('admin/code')->name('admin.code.')->group(function () {
        Route::get('/', [CodeAdminController::class, 'page'])->name('page');
        Route::patch('settings', [CodeAdminController::class, 'settings'])->name('settings');
        // The most any workflow's runs may set as their limits (#161)
        Route::patch('limits', [CodeAdminController::class, 'limits'])->name('limits');
        Route::post('libraries', [CodeAdminController::class, 'store'])->middleware('throttle:20,1')->name('libraries.store');
        Route::patch('libraries/{library}', [CodeAdminController::class, 'update'])->name('libraries.update');
        Route::delete('libraries/{library}', [CodeAdminController::class, 'destroy'])->name('libraries.destroy');
    });
});
