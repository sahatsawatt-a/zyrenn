<?php

namespace Tests\Feature;

use App\Http\Middleware\ThrottlePerRoute;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * A throttle:N,M limit counts one person's calls to that route only: busy on
 * one throttled route, they are not refused on another.
 */
class ThrottlePerRouteTest extends TestCase
{
    use RefreshDatabase;

    public function test_each_route_counts_its_own_calls()
    {
        Route::middleware(['web', ThrottlePerRoute::class.':2,1'])->group(function () {
            Route::get('/_throttle/one', fn () => 'one')->name('throttle-one');
            Route::get('/_throttle/two', fn () => 'two')->name('throttle-two');
            Route::get('/_throttle/three', fn () => 'three');
        });

        $this->actingAs(User::factory()->create());

        $this->get('/_throttle/one')->assertOk();
        $this->get('/_throttle/one')->assertOk();
        $this->get('/_throttle/one')->assertTooManyRequests();

        // Another route, its own count: also for one with no name
        $this->get('/_throttle/two')->assertOk();
        $this->get('/_throttle/two')->assertOk();
        $this->get('/_throttle/two')->assertTooManyRequests();
        $this->get('/_throttle/three')->assertOk();

        // Someone else is counted apart
        $this->actingAs(User::factory()->create())->get('/_throttle/one')->assertOk();
    }

    public function test_the_throttle_alias_is_the_per_route_one()
    {
        $this->assertSame(ThrottlePerRoute::class, app('router')->getMiddleware()['throttle']);
    }
}
