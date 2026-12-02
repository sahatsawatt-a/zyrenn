<?php

namespace App\Jobs;

use App\Models\Graphic\Graphic;
use App\Models\User;
use App\Support\Graphic\GraphicRender;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * The picture a list shows of a graphic, drawn again after a change made
 * without its page open (MCP): the design editor sends its own as it saves.
 * Several changes in a row are one picture, of how they left it.
 */
class PictureGraphic implements ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Queueable;

    public int $timeout = 150;

    public int $tries = 1;

    public int $uniqueFor = 300;

    public function __construct(public int $graphicId, public ?int $viewerId = null)
    {
        $this->delay(now()->addSeconds(3));
    }

    public function uniqueId(): string
    {
        return (string) $this->graphicId;
    }

    public function handle(): void
    {
        $graphic = Graphic::find($this->graphicId);

        if ($graphic === null) {
            return;
        }

        try {
            $picture = GraphicRender::listPicture($graphic, User::query()->find($this->viewerId));
        } catch (ConnectionException|RuntimeException $failed) {
            // Its list keeps the picture it had
            Log::warning('A design could not be pictured', ['graphic' => $graphic->ref_id, 'why' => $failed->getMessage()]);

            return;
        }

        $graphic->keepPreview($picture);
    }
}
