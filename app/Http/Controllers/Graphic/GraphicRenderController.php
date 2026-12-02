<?php

namespace App\Http\Controllers\Graphic;

use App\Http\Controllers\Controller;
use App\Models\Graphic\Graphic;
use App\Models\User;
use App\Support\Graphic\GraphicRender;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class GraphicRenderController extends Controller
{
    /**
     * A graphic's pages made into a file for the renderer (GraphicRender),
     * with nothing round them. Reached only by a signed link, which is the
     * renderer's whole permission.
     */
    public function page(Request $request, Graphic $graphic): Response
    {
        $validated = $request->validate([
            'format' => ['required', Rule::in(GraphicRender::FORMATS)],
            'page' => ['nullable', 'string', 'max:40'],
            'side' => ['required', 'integer', 'between:16,'.GraphicRender::MOST_SIDE],
            'viewer' => ['nullable', 'integer'],
        ]);
        $page = $validated['page'] ?? null;
        $pages = $page === null ? $graphic->pages : array_values(array_filter($graphic->pages, fn (array $one) => (string) $one['id'] === $page));
        abort_if($pages === [], 404);

        return Inertia::render('media/GraphicRender', [
            'pages' => GraphicRender::signed($graphic, $pages, isset($validated['viewer']) ? User::query()->find((int) $validated['viewer']) : null),
            'size' => $graphic->only(['width', 'height']),
            'format' => $validated['format'],
            'side' => (int) $validated['side'],
        ]);
    }
}
