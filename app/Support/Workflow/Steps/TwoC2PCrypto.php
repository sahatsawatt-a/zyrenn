<?php

namespace App\Support\Workflow\Steps;

use RuntimeException;

/**
 * The tokens 2C2P's APIs are spoken in, made with PHP's own OpenSSL: a JWT
 * signed HS256 with the merchant's secret key (payments), and -- for
 * refunds and recurring changes -- a JWE (RSA-OAEP, A256GCM) to 2C2P's
 * public key, signed as a JWS (PS256) with the merchant's private key.
 * OpenSSL signs only with PKCS #1 v1.5 padding, so PSS is laid out here
 * (RFC 8017, EMSA-PSS with SHA-256 and a 32-byte salt) and the key used raw.
 */
final class TwoC2PCrypto
{
    private const SALT = 32;

    public static function part(string $raw): string
    {
        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }

    public static function raw(string $part): string
    {
        return (string) base64_decode(strtr($part, '-_', '+/'), true);
    }

    // --- HS256: payments ---

    /**
     * @param  array<string, mixed>  $claims
     */
    public static function jwt(array $claims, string $secret): string
    {
        $signing = self::part((string) json_encode(['typ' => 'JWT', 'alg' => 'HS256'])).'.'.self::part((string) json_encode($claims, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

        return $signing.'.'.self::part(hash_hmac('sha256', $signing, $secret, true));
    }

    /**
     * The claims of a JWT signed with the secret, or null when it is not.
     *
     * @return array<string, mixed>|null
     */
    public static function claims(string $jwt, string $secret): ?array
    {
        $parts = explode('.', $jwt);

        if (count($parts) !== 3 || ! hash_equals(self::part(hash_hmac('sha256', "{$parts[0]}.{$parts[1]}", $secret, true)), $parts[2])) {
            return null;
        }

        $claims = json_decode(self::raw($parts[1]), true);

        return is_array($claims) ? $claims : null;
    }

    // --- JWE + JWS: payment maintenance ---

    /**
     * Something sent to 2C2P's maintenance API: encrypted to its public
     * key, then signed with the merchant's private key.
     */
    public static function seal(string $plain, string $theirCertificate, string $ourPrivateKey): string
    {
        $key = openssl_pkey_get_public($theirCertificate) ?: throw new RuntimeException('2C2P\'s public key can\'t be read: give it as PEM, from -----BEGIN CERTIFICATE-----.');
        $header = self::part((string) json_encode(['alg' => 'RSA-OAEP', 'enc' => 'A256GCM', 'kid' => 'Default']));
        $cek = random_bytes(32);
        $iv = random_bytes(12);

        if (! openssl_public_encrypt($cek, $wrapped, $key, OPENSSL_PKCS1_OAEP_PADDING)) {
            throw new RuntimeException('2C2P\'s public key could not encrypt.');
        }

        $cipher = (string) openssl_encrypt($plain, 'aes-256-gcm', $cek, OPENSSL_RAW_DATA, $iv, $tag, $header, 16);
        $jwe = implode('.', [$header, self::part($wrapped), self::part($iv), self::part($cipher), self::part((string) $tag)]);

        return self::sign($jwe, $ourPrivateKey);
    }

    /**
     * What 2C2P's maintenance API answered: its signature checked with
     * its public key, then decrypted with the merchant's private key.
     */
    public static function open(string $jws, string $theirCertificate, string $ourPrivateKey): string
    {
        $jwe = self::verified(trim($jws), $theirCertificate) ?? throw new RuntimeException('2C2P\'s answer is not signed with its key.');
        $parts = explode('.', $jwe);
        $key = openssl_pkey_get_private($ourPrivateKey) ?: throw new RuntimeException('The merchant private key can\'t be read.');

        if (count($parts) !== 5 || ! openssl_private_decrypt(self::raw($parts[1]), $cek, $key, OPENSSL_PKCS1_OAEP_PADDING)) {
            throw new RuntimeException('2C2P\'s answer could not be decrypted with the merchant private key.');
        }

        $plain = openssl_decrypt(self::raw($parts[3]), 'aes-256-gcm', (string) $cek, OPENSSL_RAW_DATA, self::raw($parts[2]), self::raw($parts[4]), $parts[0]);

        return is_string($plain) ? $plain : throw new RuntimeException('2C2P\'s answer did not decrypt whole.');
    }

    /** A compact JWS (PS256) of the payload. */
    public static function sign(string $payload, string $privateKey): string
    {
        $key = openssl_pkey_get_private($privateKey) ?: throw new RuntimeException('The merchant private key can\'t be read: give it as PEM, from -----BEGIN PRIVATE KEY-----.');
        $signing = self::part((string) json_encode(['alg' => 'PS256'])).'.'.self::part($payload);
        $bits = self::bits($key);
        $encoded = str_pad(self::pss($signing, $bits - 1), (int) ceil($bits / 8), "\0", STR_PAD_LEFT);

        if (! openssl_private_encrypt($encoded, $signature, $key, OPENSSL_NO_PADDING)) {
            throw new RuntimeException('The merchant private key could not sign.');
        }

        return $signing.'.'.self::part($signature);
    }

    /**
     * The payload of a JWS (PS256) signed by the key, or null when it is not.
     */
    public static function verified(string $jws, string $publicKey): ?string
    {
        $parts = explode('.', $jws);
        $key = openssl_pkey_get_public($publicKey);

        if (count($parts) !== 3 || $key === false || ! openssl_public_decrypt(self::raw($parts[2]), $encoded, $key, OPENSSL_NO_PADDING)) {
            return null;
        }

        $bits = self::bits($key) - 1;

        return self::pssMatches("{$parts[0]}.{$parts[1]}", substr((string) $encoded, -(int) ceil($bits / 8)), $bits) ? self::raw($parts[1]) : null;
    }

    /** How long the key is, in bits. */
    private static function bits(\OpenSSLAsymmetricKey $key): int
    {
        $details = openssl_pkey_get_details($key);

        return is_array($details) ? (int) $details['bits'] : throw new RuntimeException('The key can\'t be read.');
    }

    /** EMSA-PSS-ENCODE (RFC 8017 9.1.1), SHA-256, MGF1-SHA-256. */
    private static function pss(string $message, int $bits): string
    {
        $length = (int) ceil($bits / 8);
        $salt = random_bytes(self::SALT);
        $hash = hash('sha256', "\0\0\0\0\0\0\0\0".hash('sha256', $message, true).$salt, true);
        $db = str_repeat("\0", $length - self::SALT - 32 - 2)."\x01".$salt;
        $masked = $db ^ self::mgf1($hash, $length - 33);
        $masked[0] = chr(ord($masked[0]) & (0xFF >> (8 * $length - $bits)));

        return $masked.$hash."\xbc";
    }

    /** EMSA-PSS-VERIFY (RFC 8017 9.1.2). */
    private static function pssMatches(string $message, string $encoded, int $bits): bool
    {
        $length = (int) ceil($bits / 8);

        if (strlen($encoded) !== $length || $encoded[$length - 1] !== "\xbc") {
            return false;
        }

        $masked = substr($encoded, 0, $length - 33);
        $hash = substr($encoded, $length - 33, 32);
        $db = $masked ^ self::mgf1($hash, $length - 33);
        $db[0] = chr(ord($db[0]) & (0xFF >> (8 * $length - $bits)));
        $at = strpos($db, "\x01");

        if ($at === false || trim(substr($db, 0, $at), "\0") !== '') {
            return false;
        }

        $salt = substr($db, $at + 1);

        return hash_equals($hash, hash('sha256', "\0\0\0\0\0\0\0\0".hash('sha256', $message, true).$salt, true));
    }

    private static function mgf1(string $seed, int $length): string
    {
        $mask = '';

        for ($counter = 0; strlen($mask) < $length; $counter++) {
            $mask .= hash('sha256', $seed.pack('N', $counter), true);
        }

        return substr($mask, 0, $length);
    }
}
