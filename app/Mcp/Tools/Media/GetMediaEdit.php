<?php

namespace App\Mcp\Tools\Media;

use App\Mcp\Tools\DriveTool;
use App\Models\User;
use App\Support\Drive\MediaRenders;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('How an edit edit-media started is going: waiting, making (how far, 0 to 1), done (the Drive file made, and for a loudness target what came of it: "mode" linear is one gain throughout, dynamic means it rode the level to stay under the peak limit) or failed (why). With "wait", answers once it has ended or the time is up.')]
class GetMediaEdit extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'render' => $schema->string()->max(40)->description('As edit-media gave it.')->required(),
            'wait' => $schema->integer()->min(0)->max(120)->default(0)->description('Seconds to wait for it to end.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $render = trim((string) $request->get('render'));
        $answer = self::waited($render, $this->targetUser($request), (int) ($request->get('wait') ?? 0));

        return $answer['state'] === 'gone'
            ? Response::error("There is no edit {$render} being made for you: it may have ended more than a day ago.")
            : Response::structured($answer);
    }

    /**
     * How the render is going, once it has ended or `$wait` seconds have passed.
     *
     * @return array<string, mixed>
     */
    public static function waited(string $id, User $by, int $wait): array
    {
        $until = microtime(true) + $wait;

        do {
            $render = MediaRenders::of($id, $by);

            if ($render === null) {
                return ['render' => $id, 'state' => 'gone'];
            }

            if (in_array($render['state'], ['done', 'failed'], true) || microtime(true) >= $until) {
                break;
            }

            usleep(1_000_000);
        } while (true);

        return [
            'render' => $id,
            'state' => $render['state'],
            'edit' => $render['say'],
            'as' => $render['as'],
            ...(isset($render['done']) && $render['state'] === 'making' ? ['done' => round($render['done'], 2)] : []),
            ...(isset($render['file']) ? ['file' => $render['file']] : []),
            ...(isset($render['loudness']) ? ['loudness' => $render['loudness']] : []),
            ...(isset($render['error']) ? ['error' => $render['error']] : []),
        ];
    }
}
