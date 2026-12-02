<?php

namespace App\Http\Controllers\Graphic;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Graphic\BrandKit;
use App\Support\Drive\PhotoLayers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A space's brand kit: the colours, fonts and logos its graphics are made
 * in, set once and offered in every design of the space.
 */
class BrandKitController extends Controller
{
    use ActsForOwner;

    public function show(Request $request): JsonResponse
    {
        return response()->json(['brand' => $this->owner($request)->brandKit()->first()?->content ?? BrandKit::EMPTY]);
    }

    public function update(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'colours' => ['present', 'array', 'max:24'],
            'colours.*' => ['string', 'regex:'.PhotoLayers::COLOUR],
            'fonts' => ['present', 'array', 'max:6'],
            'fonts.*' => ['string', 'in:'.implode(',', PhotoLayers::FONTS)],
            'logos' => ['present', 'array', 'max:12'],
            'logos.*.src' => ['required', 'string', 'max:64', 'regex:'.PhotoLayers::PICTURE],
            'logos.*.name' => ['nullable', 'string', 'max:200'],
        ]);

        $content = [
            'colours' => array_values(array_unique(array_map('strtolower', $validated['colours']))),
            'fonts' => array_values(array_unique($validated['fonts'])),
            'logos' => array_values(array_map(fn (array $logo) => ['src' => $logo['src'], 'name' => (string) ($logo['name'] ?? '')], $validated['logos'])),
        ];

        $kit = $owner->brandKit()->first() ?? (new BrandKit)->ownedBy($owner, $request->user());
        $kit->content = $content;
        $kit->save();

        return response()->json(['brand' => $content]);
    }
}
