<?php

namespace App\Support\Workflow\Steps;

use App\Support\Workflow\HtmlText;

/**
 * A page of HTML -- an email, an answer to a webhook, a page to keep --
 * written once with {{ formulas }} in it and previewed beside its settings.
 * What a formula gives is escaped, so a value can't break the page or put
 * anything into it; {{ raw(...) }} puts HTML in as it is. Gives out html,
 * and text: the same in plain words, for an email's text version.
 */
final class HtmlStep implements Step
{
    public function run(StepContext $step): StepResult
    {
        $html = $step->html('html');

        if (trim($html) === '') {
            throw new StepFailed('Write the HTML it makes.');
        }

        $text = trim($step->text('text'));

        return new StepResult([
            'html' => $html,
            'text' => $text !== '' ? $text : HtmlText::of($html),
        ]);
    }
}
