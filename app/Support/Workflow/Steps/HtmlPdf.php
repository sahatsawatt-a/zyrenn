<?php

namespace App\Support\Workflow\Steps;

use App\Support\Chrome\Chrome;
use Illuminate\Http\Client\ConnectionException;
use RuntimeException;

/**
 * Make a PDF of a page of HTML, kept in the Drive. It is drawn with nothing to
 * reach: no network and no scripts, so what is written into a page can't call
 * this machine's own services. A picture has to be in the page itself, as data.
 */
final class HtmlPdf implements Step
{
    /** The most HTML it takes. */
    private const MAX_BYTES = 5 * 1024 * 1024;

    public function run(StepContext $step): StepResult
    {
        $html = $step->html('html');

        if (trim($html) === '') {
            throw new StepFailed('Write the HTML to make a PDF of.');
        }

        if (strlen($html) > self::MAX_BYTES) {
            throw new StepFailed('That HTML is larger than '.intdiv(self::MAX_BYTES, 1024 * 1024).' MB.');
        }

        try {
            $response = Chrome::post('/html-pdf', [
                'html' => $html,
                'format' => $step->setting('paper') === 'letter' ? 'Letter' : 'A4',
                'landscape' => $step->setting('turned') === 'landscape',
            ]);
        } catch (ConnectionException) {
            throw new StepFailed('The PDF maker did not answer.', retryable: true, retryAfter: 30);
        } catch (RuntimeException $e) {
            throw new StepFailed('The PDF could not be made: '.$e->getMessage());
        }

        $temp = (string) tempnam(sys_get_temp_dir(), 'workflow-pdf-');
        file_put_contents($temp, $response->body());

        return DriveSteps::keep($step, ['path' => $temp, 'name' => 'page.pdf']);
    }
}
