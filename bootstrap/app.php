<?php

use App\Http\Middleware\HandleAppearance;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\PasskeysWhereYouAre;
use App\Http\Middleware\QuietOutside;
use App\Http\Middleware\ThrottlePerRoute;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        channels: __DIR__.'/../routes/channels.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->encryptCookies(except: ['appearance', 'sidebar_state']);

        // A proxy terminates TLS and forwards plain http to nginx, so without
        // reading X-Forwarded-Proto the app builds http:// URLs on an https page
        // and the browser blocks them as mixed content. `app` publishes no port,
        // so these headers can only come from `web` on the compose network.
        $middleware->trustProxies(at: '*');

        // First of all, so that whatever fails after it fails quietly outside
        $middleware->prepend(QuietOutside::class);

        // A throttle:N,M limit is each route's own, not one count of all a
        // person's throttled calls (ThrottlePerRoute)
        $middleware->alias(['throttle' => ThrottlePerRoute::class]);

        // Note and board autosave send a document, not a form: spaces at the edges
        // of a note's text nodes are content (e.g. "Energy is " before a formula),
        // and a board's shapes carry empty strings that mean "nothing written here"
        // -- turned into nulls, the canvas has no label to draw. Both run before
        // routing, so they match on method + path rather than route name.
        // The collaboration server stores the same documents, whole. An Arduino
        // sketch goes as written too: its blank first lines count in the line
        // numbers the compiler's errors give.
        $autosave = fn (Request $request) => ($request->isMethod('PATCH')
            && ($request->is('notes/*') || $request->is('boards/*')))
            || $request->is('internal/collab/*')
            || $request->is('arduino/compile');

        // The collaboration server stores shared documents with its own secret
        // (VerifyCollabSecret), and an agent uploads to the Drive with a signed
        // link (DriveUploadLinkController), and outside services send workflows
        // their events with signatures of their own (HookController): none has
        // a session to carry a CSRF token in.
        $middleware->preventRequestForgery(except: ['internal/collab/*', 'drive/upload', 'hooks/*']);

        $middleware->trimStrings(except: [$autosave]);
        $middleware->convertEmptyStringsToNull(except: [$autosave]);

        $middleware->web(append: [
            // A passkey made and used at whichever of the app's addresses you are at
            PasskeysWhereYouAre::class,
            HandleAppearance::class,
            HandleInertiaRequests::class,
            AddLinkHeadersForPreloadedAssets::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
