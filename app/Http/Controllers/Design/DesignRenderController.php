<?php

namespace App\Http\Controllers\Design;

use App\Http\Controllers\Controller;
use App\Models\Design\Design;
use App\Models\User;
use App\Support\Design\Components;
use App\Support\Design\DesignRender;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class DesignRenderController extends Controller
{
    /**
     * The design drawn for the renderer (DesignRender), with nothing round
     * it: as first seen in 3D, or from several sides. Reached only by a
     * signed link, which is the renderer's whole permission.
     */
    public function page(Request $request, Design $design): Response
    {
        $validated = $request->validate([
            'views' => ['required', Rule::in([...DesignRender::VIEWS, DesignRender::LIST])],
            'viewer' => ['nullable', 'integer'],
        ]);
        // Who asked for the picture: the designs it uses are those they may see
        $viewer = isset($validated['viewer']) ? User::query()->find((int) $validated['viewer']) : null;

        return Inertia::render('designs/Render', [
            'title' => $design->title,
            'source' => $design->source,
            'components' => Components::of($design, $viewer),
            'views' => $validated['views'],
        ]);
    }
}
