<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The system's 3D store, for its admins: the designs the app draws for
 * everyone -- the parts a circuit shows in 3D, and the pieces they are made
 * from. They are kept with the code (resources/js/features/designs/system),
 * so the page has all it shows already.
 */
class ModelStoreController extends Controller
{
    public function page(): Response
    {
        Gate::authorize('admin');

        return Inertia::render('admin/Models');
    }
}
