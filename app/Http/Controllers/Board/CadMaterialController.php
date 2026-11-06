<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A person's own laser materials (features/cad/materials): each sheet they cut,
 * with the thickness, kerf, colour, joints, speed and passes they tested for it.
 * Theirs on every device and in every space; nobody else's to see.
 */
class CadMaterialController extends Controller
{
    /** The most one person keeps. */
    public const MOST = 40;

    public function index(Request $request): JsonResponse
    {
        return response()->json(['materials' => $request->user()->cad_materials ?? []]);
    }

    /** The whole list, as it is now: saved, changed or taken away. */
    public function update(Request $request): JsonResponse
    {
        $valid = $request->validate([
            'materials' => ['present', 'array', 'max:'.self::MOST],
            'materials.*.key' => ['required', 'string', 'max:40', 'regex:/^mine-[a-z0-9-]+$/', 'distinct'],
            'materials.*.label' => ['required', 'string', 'max:60'],
            'materials.*.thickness' => ['required', 'numeric', 'min:0.1', 'max:100'],
            'materials.*.kerf' => ['required', 'numeric', 'min:0', 'max:5'],
            'materials.*.colour' => ['required', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'materials.*.joints' => ['required', 'boolean'],
            'materials.*.speed' => ['nullable', 'numeric', 'min:1', 'max:2000'],
            'materials.*.passes' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        $materials = array_map(fn (array $one) => [
            'key' => $one['key'],
            'label' => trim($one['label']),
            'thickness' => (float) $one['thickness'],
            'kerf' => (float) $one['kerf'],
            'colour' => strtolower($one['colour']),
            'joints' => (bool) $one['joints'],
            'speed' => isset($one['speed']) ? (float) $one['speed'] : null,
            'passes' => isset($one['passes']) ? (int) $one['passes'] : null,
        ], $valid['materials']);

        $request->user()->forceFill(['cad_materials' => $materials])->save();

        return response()->json(['materials' => $materials]);
    }
}
