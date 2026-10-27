<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\Code\Codebase;
use App\Support\Connections\Services;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Storage;

/**
 * GitHub: read a repository -- its files at a branch, tag or commit, in one
 * download (GitHub's zip of it) rather than a call a file, kept in the Drive
 * for the Code steps to read. Its earlier copy of the same name is written
 * over, so links to it go on working. Gives out the file, and what is in it by language.
 */
final class GithubRepoRead implements Step
{
    /** A repository larger than this is not downloaded. */
    private const MOST_BYTES = 200 * 1024 * 1024;

    public function run(StepContext $step): StepResult
    {
        $github = References::connection($step->owner(), (string) $step->setting('connection'), [Services::GITHUB])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');
        $repo = GithubCall::repo($step, $github);
        $ref = trim($step->text('ref'));
        $temp = (string) tempnam(sys_get_temp_dir(), 'repo-');

        try {
            try {
                // GitHub answers with a moment's address on codeload, followed by itself
                $response = GithubCall::http($github)->timeout(140)->withOptions(['sink' => $temp])
                    ->get(GithubCall::API.$repo.'/zipball'.($ref === '' ? '' : '/'.rawurlencode($ref)));
            } catch (ConnectionException) {
                throw new StepFailed('Could not reach GitHub, or the download took too long.', retryable: true);
            }

            if (! $response->successful()) {
                throw new StepFailed(match ($response->status()) {
                    401, 403 => 'GitHub refused the token for this repository: it needs Contents read.',
                    404 => 'GitHub has no such repository or branch, or the token may not see it.',
                    default => "GitHub answered with {$response->status()}.",
                }, retryable: $response->serverError());
            }

            if (filesize($temp) > self::MOST_BYTES) {
                throw new StepFailed('That repository is larger than '.intdiv(self::MOST_BYTES, 1024 * 1024).' MB downloaded.');
            }

            $languages = [];
            $count = 0;

            foreach (Codebase::files($temp) as $file) {
                $count++;
                $languages[$file['language']] = ($languages[$file['language']] ?? 0) + substr_count($file['text'], "\n") + 1;
            }

            arsort($languages);
            $name = DriveFile::nameOnly($step->text('name')) ?: str_replace('/', '-', substr($repo, 7)).($ref === '' ? '' : '-'.preg_replace('/[^A-Za-z0-9._-]+/', '-', $ref)).'.zip';
            $folder = DriveSteps::folder($step);
            $there = $step->owner()->driveFiles()->where('name', $name)->where('folder_id', $folder?->id)->latest('id')->first();

            // The copy kept before is written over: links to it still work
            if ($there !== null && copy($temp, Storage::disk(DriveFile::DISK)->path($there->path))) {
                $there->forceFill(['size' => (int) filesize($temp), 'updated_by' => $step->run->actor()->id])->save();
                $there->touch();
                $file = $there;
            } else {
                $file = DriveFile::keep($temp, $name, $step->owner(), $folder, $step->run->actor());
            }
        } finally {
            @unlink($temp);
        }

        return new StepResult([
            'file' => DriveSteps::summary($file),
            'repo' => substr($repo, 7),
            'ref' => $ref === '' ? null : $ref,
            'files' => $count,
            'lines' => array_sum($languages),
            'languages' => $languages,
        ]);
    }
}
