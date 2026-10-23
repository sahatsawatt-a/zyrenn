<?php

use App\Http\Controllers\Admin\ProjectTypeController;
use App\Http\Controllers\ProjectAppsController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectInvitationController;
use App\Http\Controllers\ProjectMemberController;
use Illuminate\Support\Facades\Route;

// What is in a project is under /p/{project} too, through each feature's Route::owned()
Route::middleware(['auth', 'verified'])->group(function () {
    Route::post('projects', [ProjectController::class, 'store'])->name('projects.store');

    // The kinds of project there are, to choose one; and app admins keeping
    // them, with the layout of a person's own space
    Route::get('project-types', [ProjectAppsController::class, 'types'])->name('project-types.index');
    Route::prefix('admin')->name('admin.')->group(function () {
        Route::get('project-types', [ProjectTypeController::class, 'index'])->name('project-types.index');
        Route::post('project-types', [ProjectTypeController::class, 'store'])->name('project-types.store');
        Route::put('project-types/order', [ProjectTypeController::class, 'order'])->name('project-types.order');
        Route::patch('project-types/{type}', [ProjectTypeController::class, 'update'])->name('project-types.update');
        Route::delete('project-types/{type}', [ProjectTypeController::class, 'destroy'])->name('project-types.destroy');
        Route::put('personal-layout', [ProjectTypeController::class, 'personal'])->name('personal-layout.update');
    });

    Route::prefix('p/{project}')->name('projects.')->group(function () {
        Route::get('/', [ProjectController::class, 'show'])->name('show');
        Route::get('settings', [ProjectController::class, 'edit'])->name('edit');
        Route::patch('/', [ProjectController::class, 'update'])->name('update');
        Route::delete('/', [ProjectController::class, 'destroy'])->name('destroy');
        // Its type, and which apps it shows
        Route::patch('apps', [ProjectAppsController::class, 'update'])->name('apps.update');

        Route::post('members', [ProjectMemberController::class, 'store'])->name('members.store');
        Route::scopeBindings()->group(function () {
            Route::patch('members/{membership}', [ProjectMemberController::class, 'update'])->name('members.update');
            Route::delete('members/{membership}', [ProjectMemberController::class, 'destroy'])->name('members.destroy');
            // Invitations for people without an account yet (#72)
            Route::post('invitations/{invitation}/resend', [ProjectInvitationController::class, 'resend'])->name('invitations.resend');
            Route::delete('invitations/{invitation}', [ProjectInvitationController::class, 'destroy'])->name('invitations.destroy');
        });
        // The workflow that sends them, and one to start from
        Route::put('invitations/workflow', [ProjectInvitationController::class, 'workflow'])->name('invitations.workflow');
        Route::post('invitations/workflow', [ProjectInvitationController::class, 'sample'])->name('invitations.sample');
    });
});

// An invitation's link: opened before its person has an account, so not
// behind sign-in; it takes them to sign up or in, and into the project
Route::get('invitations/{token}', [ProjectInvitationController::class, 'show'])
    ->middleware('throttle:30,1')
    ->where('token', '[A-Za-z0-9]{40}')
    ->name('invitations.show');
