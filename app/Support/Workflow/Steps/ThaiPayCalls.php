<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\ThaiPay\PromptPay;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;

/**
 * What the Thai payment steps share: a call to a bank or a slip service
 * with its failures said plainly, an amount in baht, a day, and a QR code
 * kept in the Drive as a picture to send.
 */
final class ThaiPayCalls
{
    /**
     * A call made, and what it answered as JSON -- with what it said when it
     * refused, and whether it may be tried again.
     *
     * @param  callable(): Response  $call
     * @param  callable(array<string, mixed>): ?string|null  $refusal  what the answer says went wrong, when it says so in a 200
     * @return array<string, mixed>
     *
     * @throws StepFailed
     */
    public static function answer(string $label, callable $call, ?callable $refusal = null, bool $sends = false): array
    {
        try {
            $response = $call();
        } catch (ConnectionException $e) {
            // Not reached at all, it is tried again; cut off after it was sent, a payment may already be made
            throw StepFailed::cutOff($e, $label, $sends);
        }

        $body = $response->json();
        $body = is_array($body) ? $body : [];
        $said = $refusal === null ? null : $refusal($body);

        if ($response->successful() && $said === null) {
            return $body;
        }

        $said ??= self::said($body) ?? "nothing it could be read by ({$response->status()}).";
        $after = $response->header('Retry-After');

        throw match (true) {
            in_array($response->status(), [401, 403], true) => new StepFailed("{$label} refused the connection's keys: {$said}"),
            $response->status() === 429 => new StepFailed("{$label} asked to slow down.", retryable: true, retryAfter: is_numeric($after) ? (int) $after : 60),
            default => new StepFailed("{$label} said: {$said}", retryable: $response->serverError() && ! $sends),
        };
    }

    /**
     * An amount in baht, from what a person wrote: "150", "1,500.50", "฿99".
     *
     * @throws StepFailed when it is no amount
     */
    public static function baht(StepContext $step, string $setting = 'amount', bool $required = true): ?float
    {
        $text = trim($step->text($setting));

        if ($text === '' && ! $required) {
            return null;
        }

        $amount = NumberStep::read($text);

        if ($amount === null || $amount <= 0) {
            throw new StepFailed("\"{$text}\" is not an amount of baht.");
        }

        return round((float) $amount, 2);
    }

    /**
     * The step's amount in baht as the banks and gateways take it: 150.00.
     *
     * @throws StepFailed when it is no amount
     */
    public static function amount(StepContext $step): string
    {
        return number_format((float) self::baht($step), 2, '.', '');
    }

    /**
     * A day, as a person wrote it, in Bangkok: 2026-10-21. $like is another
     * way to write one, said when it can't be read.
     *
     * @throws StepFailed
     */
    public static function day(string $written, string $like = 'today'): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->toDateString();
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a day: write it as 2026-10-21, or {$like}.");
        }
    }

    /**
     * A QR code's text drawn and kept in the Drive, under the step's "name"
     * and in its "folder": what it gives out about the file.
     *
     * @return array<string, mixed>
     */
    public static function keepQr(StepContext $step, string $payload, string $named): array
    {
        $temp = (string) tempnam(sys_get_temp_dir(), 'workflow-qr-');
        file_put_contents($temp, PromptPay::png($payload));

        try {
            $name = DriveFile::nameOnly($step->text('name')) ?: $named;
            $name = pathinfo($name, PATHINFO_EXTENSION) === '' ? "{$name}.png" : $name;
            $file = DriveFile::keep($temp, $name, $step->owner(), DriveSteps::folder($step), $step->run->actor());
        } finally {
            @unlink($temp);
        }

        $summary = DriveSteps::summary($file);

        return ['file' => $summary, 'url' => $summary['url'] ?? null];
    }

    /**
     * What a refusal says, as the banks and services write it.
     *
     * @param  array<string, mixed>  $body
     */
    private static function said(array $body): ?string
    {
        foreach ([
            $body['message'] ?? null,
            $body['error']['message'] ?? null,
            $body['error'] ?? null,
            $body['status']['description'] ?? null,
            $body['statusMessage'] ?? null,
            $body['errorDesc'] ?? null,
            $body['data']['message'] ?? null,
        ] as $one) {
            if (is_string($one) && trim($one) !== '') {
                return mb_strimwidth(trim($one), 0, 300, '…');
            }
        }

        return null;
    }
}
