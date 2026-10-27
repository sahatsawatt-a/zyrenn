<?php

namespace App\Mcp\Tools\Devices;

use App\Mcp\Tools\BrowserCheckTool;
use App\Support\Device\Android;
use App\Support\Device\Devices;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;

/**
 * Base for the Android device tools: a phone or tablet on this machine's
 * USB (or Wi-Fi) read and worked by the words on its screen, as browser
 * checks work a page -- for the app's admins alone.
 */
abstract class DeviceTool extends BrowserCheckTool
{
    /** Why the user may not use a device, or null when they may. */
    protected function refused(Request $request): ?Response
    {
        return match (true) {
            ! Devices::allowed($this->targetUser($request)) => Response::error('Only the app\'s admins can use the Android devices.'),
            ! Android::there() => Response::error('There are no Android devices on this server: its devices\' service is not set up.'),
            default => null,
        };
    }

    /**
     * A device's screen for an AI client to go on from: the app in front,
     * where steps stopped if they did, and what is on it by the names steps
     * go by.
     *
     * @param  array<string, mixed>  $screen
     * @return array<string, mixed>
     */
    protected function screenDescribed(array $screen): array
    {
        $page = $this->pageDescribed($screen);

        return [
            'device' => $screen['device'] ?? null,
            'app' => $page['title'],
            'stopped' => $page['stopped'] !== null ? str_replace('This is the page before it.', 'This is the screen after it.', $page['stopped']) : null,
            'things' => array_map(fn (array $thing, array $was) => [
                ...$thing,
                ...(isset($was['checked']) ? ['checked' => $was['checked']] : []),
                ...(($was['disabled'] ?? false) ? ['disabled' => true] : []),
            ], $page['things'], $screen['things']),
        ];
    }

    /**
     * The screen described, with its picture when asked for.
     *
     * @param  array<string, mixed>  $screen
     * @param  array<string, mixed>  $answer
     */
    protected function withPicture(array $screen, array $answer, bool $picture): Response|ResponseFactory
    {
        $shot = is_string($screen['shot'] ?? null) ? base64_decode(substr($screen['shot'], strpos($screen['shot'], ',') + 1), true) : false;

        if (! $picture || $shot === false) {
            return Response::structured($answer);
        }

        return Response::make([
            Response::text('The device\'s screen now.'),
            Response::image($shot, 'image/jpeg'),
        ])->withStructuredContent($answer);
    }
}
