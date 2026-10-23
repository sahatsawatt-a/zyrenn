<?php

namespace App\Support\ThaiPay;

use App\Models\Drive\DriveFile;
use App\Support\Workflow\Steps\DriveSteps;
use App\Support\Workflow\Steps\StepContext;
use App\Support\Workflow\Steps\StepFailed;
use App\Support\Workflow\Template;
use Illuminate\Support\Facades\Storage;

/**
 * A transfer slip, as every slip-checking step takes it and gives it out --
 * whichever bank or service checks it -- so a workflow can swap one for
 * another and the steps after it still read the same names.
 */
final class Slip
{
    /** The setting a slip-checking step takes it in. */
    public const SETTING = ['name' => 'slip', 'label' => 'Slip', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.file }}', 'drive' => 'image', 'help' => 'The slip\'s picture -- a Drive file, or the picture a chat message brought -- or the text of the small QR code on it, as "Read a slip" gives it.'];

    /**
     * The slip a step was given: the text of its QR, what that says, and its
     * picture when it was given one.
     *
     * @return array{payload: string, slip: array{kind: 'bank'|'truemoney', sending_bank: string|null, sending_bank_name: string|null, reference: string, date: string|null, country: string|null}, picture: DriveFile|null}
     *
     * @throws StepFailed when there is no slip QR to go by
     */
    public static function input(StepContext $step, string $setting = 'slip'): array
    {
        $given = $step->template($setting);
        $text = is_array($given) ? '' : trim(Template::text($given));
        $read = $text === '' ? null : SlipQr::parse($text);

        if ($read !== null) {
            return ['payload' => $text, 'slip' => $read, 'picture' => null];
        }

        $picture = DriveSteps::fileIfAny($step, $setting)
            ?? throw new StepFailed('Give it a slip: its picture, or the text of the QR code on it.');
        $payload = SlipQr::fromPicture((string) Storage::disk(DriveFile::DISK)->get($picture->path));
        $read = $payload === null ? null : SlipQr::parse($payload);

        if ($read === null) {
            throw new StepFailed("No slip QR code could be read in \"{$picture->name}\": a slip from a bank's app has one, small, near its foot.");
        }

        return ['payload' => (string) $payload, 'slip' => $read, 'picture' => $picture];
    }

    /**
     * What a check of a slip gives out. `$valid` is whether the bank or
     * service found the transfer; the rest is what it said of it.
     *
     * @param  array{amount?: mixed, currency?: string|null, paid_at?: string|null, reference?: string|null, sender?: array<string, mixed>, receiver?: array<string, mixed>, duplicate?: bool|null, message?: string|null}  $said
     * @param  array<string, mixed>  $raw  all it answered
     * @param  array<string, mixed>|null  $slip  what the slip's QR said (SlipQr::parse)
     * @return array<string, mixed>
     */
    public static function shape(string $service, bool $valid, array $said, array $raw, ?array $slip = null): array
    {
        $party = fn (array $one) => [
            'name' => self::text($one['name'] ?? null),
            'bank' => Banks::code(self::text($one['bank'] ?? null)) ?? self::text($one['bank'] ?? null),
            'bank_name' => Banks::name(self::text($one['bank'] ?? null)) ?? self::text($one['bank_name'] ?? null),
            'account' => self::text($one['account'] ?? null),
            'proxy' => self::text($one['proxy'] ?? null),
        ];

        return [
            'valid' => $valid,
            'amount' => is_numeric($said['amount'] ?? null) ? round((float) $said['amount'], 2) : null,
            'currency' => $said['currency'] ?? 'THB',
            'paid_at' => self::text($said['paid_at'] ?? null),
            'reference' => self::text($said['reference'] ?? null) ?? ($slip['reference'] ?? null),
            'sender' => $party($said['sender'] ?? ['bank' => $slip['sending_bank'] ?? null]),
            'receiver' => $party($said['receiver'] ?? []),
            'duplicate' => $said['duplicate'] ?? null,
            'message' => self::text($said['message'] ?? null),
            'service' => $service,
            'raw' => $raw,
        ];
    }

    /**
     * What a slip says, from the record Thai banks' slip lookups give --
     * SCB's, KBank's, and the services that ask them: transRef, transDate
     * (yyyymmdd) and transTime, sendingBank and receivingBank, amount, and
     * a sender and receiver each with displayName, name, account and proxy.
     *
     * @param  array<string, mixed>  $data
     * @return array{amount: mixed, paid_at: string|null, reference: mixed, sender: array<string, mixed>, receiver: array<string, mixed>}
     */
    public static function fromBankRecord(array $data): array
    {
        $party = fn (mixed $one, mixed $bank) => is_array($one) ? [
            'name' => $one['displayName'] ?? $one['name'] ?? null,
            'bank' => $bank,
            'account' => $one['account']['value'] ?? (is_scalar($one['account'] ?? null) ? $one['account'] : null),
            'proxy' => $one['proxy']['value'] ?? null,
        ] : ['bank' => $bank];
        $date = (string) ($data['transDate'] ?? '');
        $time = (string) ($data['transTime'] ?? '');

        return [
            'amount' => $data['amount'] ?? $data['paidLocalAmount'] ?? null,
            'paid_at' => preg_match('/^(\d{4})-?(\d{2})-?(\d{2})$/', $date, $d) === 1
                ? "{$d[1]}-{$d[2]}-{$d[3]}".($time !== '' ? "T{$time}+07:00" : '')
                : ($date !== '' ? trim("{$date} {$time}") : null),
            'reference' => $data['transRef'] ?? null,
            'sender' => $party($data['sender'] ?? null, $data['sendingBank'] ?? null),
            'receiver' => $party($data['receiver'] ?? null, $data['receivingBank'] ?? null),
        ];
    }

    private static function text(mixed $value): ?string
    {
        if (is_array($value)) {
            // A name given in two languages: the Thai first, as on the slip
            $value = $value['th'] ?? $value['en'] ?? $value['name'] ?? $value['value'] ?? null;
        }

        return is_scalar($value) && trim((string) $value) !== '' ? trim((string) $value) : null;
    }
}
