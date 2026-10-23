<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\ThaiPay\Emv;
use App\Support\ThaiPay\PromptPay;
use App\Support\ThaiPay\Slip;
use App\Support\ThaiPay\SlipQr;
use App\Support\Workflow\Template;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;

/**
 * PromptPay with nothing asked of anyone: a QR code to pay by, made to a
 * phone number, an ID, an e-wallet or a biller; a transfer slip's QR read
 * for what a bank looks it up by; a PromptPay QR read for whom it pays.
 */
final class PromptPayStep implements Step
{
    public function run(StepContext $step): StepResult
    {
        return new StepResult(match ($step->node['type']) {
            'promptpay.qr' => self::make($step),
            'promptpay.read_slip' => self::readSlip($step),
            'promptpay.read_qr' => self::readQr($step),
            default => throw new StepFailed("This app doesn't know the PromptPay step \"{$step->node['type']}\"."),
        });
    }

    /** @return array<string, mixed> */
    private static function make(StepContext $step): array
    {
        $biller = $step->setting('kind') === 'biller';
        $to = trim($step->text('to'));
        $amount = ThaiPayCalls::baht($step, required: false);

        try {
            $payload = PromptPay::payload($to, $amount, $biller, $biller ? $step->text('ref1') : '', $biller ? $step->text('ref2') : '');
        } catch (InvalidArgumentException $e) {
            throw new StepFailed($e->getMessage());
        }

        return [
            ...ThaiPayCalls::keepQr($step, $payload, 'promptpay-'.preg_replace('/\D/', '', $to).($amount === null ? '' : '-'.number_format($amount, 2, '-', ''))),
            'payload' => $payload,
            'amount' => $amount,
            'to' => $to,
        ];
    }

    /** @return array<string, mixed> */
    private static function readSlip(StepContext $step): array
    {
        $given = Slip::input($step);

        return [...$given['slip'], 'payload' => $given['payload']];
    }

    /**
     * Whom a PromptPay QR pays, and how much.
     *
     * @return array<string, mixed>
     */
    private static function readQr(StepContext $step): array
    {
        $given = $step->template('qr');
        $text = is_array($given) ? '' : trim(Template::text($given));

        if (! str_starts_with($text, '000201')) {
            $picture = DriveSteps::fileIfAny($step, 'qr')
                ?? throw new StepFailed('Give it a PromptPay QR: its picture, or its text.');
            $text = SlipQr::fromPicture((string) Storage::disk(DriveFile::DISK)->get($picture->path))
                ?? throw new StepFailed("No QR code could be read in \"{$picture->name}\".");
        }

        $fields = Emv::read($text) ?? throw new StepFailed('That is not a PromptPay QR code.');
        $person = isset($fields['29']) ? Emv::read($fields['29']) : null;
        $biller = isset($fields['30']) ? Emv::read($fields['30']) : null;

        [$kind, $to] = match (true) {
            isset($person['01']) => ['phone', '0'.substr($person['01'], -9)],
            isset($person['02']) => ['id', $person['02']],
            isset($person['03']) => ['ewallet', $person['03']],
            isset($biller['01']) => ['biller', $biller['01']],
            default => throw new StepFailed('That QR code pays no one by PromptPay.'),
        };

        return [
            'to' => $to,
            'kind' => $kind,
            'amount' => isset($fields['54']) && is_numeric($fields['54']) ? (float) $fields['54'] : null,
            'ref1' => $biller['02'] ?? null,
            'ref2' => $biller['03'] ?? null,
            'valid' => Emv::checks($text, '63'),
            'payload' => $text,
        ];
    }
}
