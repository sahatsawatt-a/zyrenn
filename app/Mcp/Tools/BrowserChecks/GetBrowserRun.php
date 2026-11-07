<?php

namespace App\Mcp\Tools\BrowserChecks;

use App\Jobs\MakeFilmFrames;
use App\Mcp\Tools\BrowserCheckTool;
use App\Support\Browser\FilmFrames;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('How a run of browser checks went, or is going: a sentence for the whole run, each check\'s verdict (where it stopped and why), the Drive addresses of its pictures and films, and any bug tickets it filed. With "wait" (seconds, up to 120) it answers once the run has ended or the time is up. For the app\'s admins, "log": true adds its log -- what each step met in the browser: its console, page errors and failed requests, hidden values blotted out; left out, only how many entries it has.')]
class GetBrowserRun extends BrowserCheckTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->description('The run\'s ref_id, as run-browser-suite gave it.')->required(),
            'wait' => $schema->integer()->min(0)->max(120)->default(0)->description('Seconds to wait for it to end, as run-browser-suite\'s "wait".'),
            'log' => $schema->boolean()->description('Admins: the run\'s log as well. Large; left out unless asked for.'),
            'frames' => $schema->boolean()->description('For a filmed run: each film at a glance -- a picture every few seconds, side by side in one strip image in the Drive (get-file reads it), each "shot" with its time in the film and the caption up then. To check captions against the screen without playing the film.'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $run = $this->runCalled($this->targetOwner($request), trim((string) $request->get('ref_id')));
        $this->waitFor($run, (int) $request->get('wait', 0));
        $frames = (bool) $request->get('frames', false);

        if ($frames && FilmFrames::wanted($run->refresh())) {
            MakeFilmFrames::dispatch($run->id);
        }

        return Response::structured($this->runDescribed(
            $run->refresh(),
            log: $this->seesLogs($request) && (bool) $request->get('log', false),
            logCounted: $this->seesLogs($request),
            frames: $frames,
        ));
    }
}
