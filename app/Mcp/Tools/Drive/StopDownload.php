<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DownloadTool;
use App\Support\Video\Downloads;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Stop a download that is still going. Files of a post already put in the Drive stay there. One that has ended is left as it is.')]
class StopDownload extends DownloadTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->description('The download, as download-link or get-download gave it.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $download = $this->found($user, $request->validate(['ref_id' => ['required', 'string', 'max:16']])['ref_id']);

        if ($download instanceof Response) {
            return $download;
        }

        Downloads::stop($download);

        return Response::structured($this->told($download));
    }
}
