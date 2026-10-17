<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Support\Apps;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Which apps a person's own space shows: the layout an app admin keeps, and
 * their own switches on top of it.
 */
class AppsController extends Controller
{
    public function edit(Request $request): Response
    {
        $space = Apps::of($request->user());

        return Inertia::render('settings/Apps', [
            'layout' => $space['groups'],
            'on' => $space['on'],
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $valid = $request->validate([
            'apps' => ['required', 'array'],
            'apps.*' => ['boolean'],
        ]);

        $user = $request->user();
        $switched = (array) ($user->apps ?? []);

        foreach ($valid['apps'] as $app => $on) {
            abort_unless(in_array($app, Apps::keys(), true) && ! Apps::REGISTRY[$app], 422, __('":app" is not an app of your own space.', ['app' => $app]));
            $switched[$app] = (bool) $on;
        }

        $user->forceFill(['apps' => $switched])->save();

        return back();
    }
}
