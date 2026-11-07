<?php

namespace App\Http\Controllers\Map;

use App\Http\Controllers\Controller;
use App\Models\Map\Trip;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

class TripCopyController extends Controller
{
    /**
     * A copy of the trip -- its days, stops, stays, flights, costs and
     * rates -- beside it in its folder, as it was last saved (the page saves
     * what is changing first), and opened: to try another way of doing it
     * without losing this one. Only someone who may change the trip copies it.
     */
    public function store(Request $request, Trip $trip): RedirectResponse
    {
        Gate::authorize('update', $trip);

        $copy = (new Trip)->ownedBy($trip->owner(), $request->user());
        $copy->title = Str::limit(trim($trip->title) === '' ? 'New trip (copy)' : $trip->title.' (copy)', 255, '');
        $copy->content = $trip->content;
        $copy->folder_id = $trip->folder_id;
        $copy->save();

        return to_route('trips.show', $copy);
    }
}
