<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

/**
 * How the app looks and behaves for the person. Light or dark is the
 * browser's to remember (useAppearance); whether spelling is checked goes
 * with the person, on every device.
 */
class AppearanceController extends Controller
{
    public function update(Request $request): RedirectResponse
    {
        $validated = $request->validate(['spellcheck' => ['required', 'boolean']]);

        $request->user()->forceFill(['spellcheck' => $validated['spellcheck']])->save();

        return back();
    }
}
