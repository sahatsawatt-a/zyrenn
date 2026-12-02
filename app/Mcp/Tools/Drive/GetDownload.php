<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DownloadTool;
use App\Models\Downloads\Download;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('How a download download-link started is going: waiting, downloading (how far), saving (into the Drive), done (the file, or a post\'s folder), failed (why) or stopped. With "wait", answers once it has ended or the time is up. Without a "ref_id", the user\'s latest downloads, newest first.')]
class GetDownload extends DownloadTool
{
    /** How many of the latest it lists. */
    private const LATEST = 10;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->description('The download, as download-link gave it. Left out, the latest ones.'),
            'wait' => $this->waitArgument($schema, 0),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $validated = $request->validate([
            'ref_id' => ['nullable', 'string', 'max:16'],
            'wait' => ['nullable', 'integer', 'min:0', 'max:'.self::LONGEST_WAIT],
        ]);

        if (blank($validated['ref_id'] ?? null)) {
            $latest = Download::query()->where('user_id', $user->id)->with(['driveFile.folder', 'driveFolder'])->latest('id')->limit(self::LATEST)->get();

            return Response::structured(['downloads' => $latest->map($this->told(...))->all()]);
        }

        $download = $this->found($user, $validated['ref_id']);

        return $download instanceof Response
            ? $download
            : Response::structured($this->told($this->waited($download, $validated['wait'] ?? 0)));
    }
}
