<?php

namespace App\Mcp\Tools\Designs;

use App\Mcp\Tools\DesignTool;
use App\Models\Design\Design;
use App\Models\User;
use App\Support\Design\DesignRender;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\Client\ConnectionException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description('Get a 3D design: its whole text ("source"), its sizes with their values and slider ranges, and its parts by name, each with its shape, whether it is a hole, and its line. Change it with update-design, by part and size name. Sizes and weights are worked out on the design page, not here. "image": true also sends a picture of it as the app builds and draws it -- holes as faint red ghosts -- seen from several sides ("views": "four" for front, right, top and 3D, the default; "six" for every side and 3D; "3d" for one view): look your work over from more than one side after changing it.')]
class GetDesign extends DesignTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'image' => $schema->boolean()->description('true: also a PNG of it as the app draws it.'),
            'views' => $schema->string()->enum(DesignRender::VIEWS)->description('With "image": "four" (front, right, top, 3D; the default), "six" (every side and 3D) or "3d" (one view).'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'image' => ['nullable', 'boolean'],
            'views' => ['nullable', 'in:'.implode(',', DesignRender::VIEWS)],
        ]);

        /** @var Design|null $design */
        $design = $this->find($owner, $validated['ref_id']);

        if (! $design) {
            return $this->notFound($validated['ref_id']);
        }

        $answer = [
            ...$this->summary($design),
            'source' => $design->source,
            ...$this->outline($design),
            // A robot's program as blocks (#153), made on its Robot view: only how big
            ...($design->program ? ['program' => Design::blockCount($design->program).' blocks, on its Robot view’s Program'] : []),
        ];

        if (! ($validated['image'] ?? false)) {
            return Response::structured($answer);
        }

        $views = $validated['views'] ?? 'four';

        // The picture is a help, not the answer: if it can't be drawn, say so and answer anyway
        try {
            $picture = Response::image(DesignRender::png($design, $views, $request->user() instanceof User ? $request->user() : null), 'image/png');
        } catch (ConnectionException|RuntimeException $e) {
            report($e);
            $picture = Response::text('The picture of the design could not be drawn just now; its text is below.');
        }

        return Response::make([
            Response::text("\"{$design->title}\", as the app draws it".match ($views) {
                'four' => ': from the front, the right, the top, and in 3D.',
                'six' => ': from every side, and in 3D.',
                default => ', in 3D.',
            }),
            $picture,
        ])->withStructuredContent($answer);
    }
}
