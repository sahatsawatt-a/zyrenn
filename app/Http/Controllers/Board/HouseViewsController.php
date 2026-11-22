<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Support\FloorPlan\PlanSettings;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class HouseViewsController extends Controller
{
    /**
     * A house pictured for the server's browser (App\Support\FloorPlan\HouseViews):
     * built and shot from the views asked for, nothing round it. Reached only
     * by a signed link, which is the browser's whole permission.
     */
    public function page(Request $request, Board $board): Response
    {
        abort_unless($board->isFloorPlan(), 404);
        $ask = json_decode((string) $request->query('ask', '{}'), true);

        return Inertia::render('houses/Views', [
            'items' => array_values(array_filter($board->content['items'] ?? [], 'is_array')),
            'settings' => PlanSettings::merge($board->plan),
            'ask' => is_array($ask) ? $ask : [],
            'title' => $board->title,
        ]);
    }
}
