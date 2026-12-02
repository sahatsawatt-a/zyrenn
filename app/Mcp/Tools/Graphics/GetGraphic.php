<?php

namespace App\Mcp\Tools\Graphics;

use App\Mcp\Tools\GraphicTool;
use App\Models\Graphic\Graphic;
use App\Support\Graphic\GraphicRender;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\Client\ConnectionException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description(<<<'TEXT'
Read a graphic: its pages, each with its background and its layers from the back to the front, as
create-graphic writes them (what is as usual left out). One with many layers answers with what each page
holds: ask for a "page" to have its layers. "image": true also sends a picture of the page (the first
unless "page" says) as the app draws it: look after every change, since how high words come out, and so
what they cover, is only seen there.
TEXT)]
class GetGraphic extends GraphicTool
{
    /** Layers told of at once when no page is asked for. */
    private const MOST_AT_ONCE = 60;

    /** The longest side of the picture sent. */
    private const PICTURE_SIDE = 1200;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'page' => $schema->string()->max(40)->description('Just this page: its number (1 is the first) or id.'),
            'image' => $schema->boolean()->description('true: also a picture of the page.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $graphic = $this->asked($request);

        if ($graphic instanceof Response) {
            return $graphic;
        }

        $validated = $request->validate(['page' => ['nullable', 'max:40'], 'image' => ['nullable', 'boolean']]);
        $named = isset($validated['page']) ? (string) $validated['page'] : null;
        $asked = $named === null ? null : $this->pageId($graphic, $named);

        if ($named !== null && $asked === null) {
            return Response::error("The design has no page \"{$named}\": its pages are 1 to ".count($graphic->pages).'.');
        }

        $answer = [...$this->summary($graphic), 'pages' => $this->pages($graphic, $asked)];

        if (! ($validated['image'] ?? false)) {
            return Response::structured($answer);
        }

        // The picture is a help, not the answer: if it can't be drawn, say so and answer anyway
        try {
            $picture = Response::image(GraphicRender::file($graphic, 'jpg', $asked ?? (string) $graphic->pages[0]['id'], self::PICTURE_SIDE, $this->targetUser($request)), 'image/jpeg');
        } catch (ConnectionException|RuntimeException $e) {
            report($e);
            $picture = Response::text("The picture of the page could not be drawn: {$e->getMessage()}");
        }

        return Response::make([
            Response::text("\"{$graphic->name}\", page ".($named ?? '1').', as the app draws it.'),
            $picture,
        ])->withStructuredContent($answer);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function pages(Graphic $graphic, ?string $asked): array
    {
        $edits = $this->edits($graphic);
        $layers = array_sum(array_map(fn (array $page) => count($page['layers']['items']), $graphic->pages));
        $told = [];

        foreach ($graphic->pages as $at => $page) {
            if ($asked === null || (string) $page['id'] === $asked) {
                $told[] = $edits->told($page, $at + 1, short: $asked === null && $layers > self::MOST_AT_ONCE);
            }
        }

        return $told;
    }
}
