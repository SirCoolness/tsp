<?php

namespace App\Auth\TwoFactor;

use App\Models\User;

abstract class TwoFactorMethod
{
    public function __construct(protected array $config)
    {
    }

    /** Builds the method the subclass names: SmsMethod::make() gives an SmsMethod. */
    public static function make(array $config): static
    {
        return new static($config);
    }

    /** Sends or shows the challenge; returns what the login page should say. */
    abstract public function challenge(User $user): string;

    abstract public function verify(User $user, string $code): bool;

    public function label(): string
    {
        return class_basename(static::class);
    }

    protected function randomCode(int $length): string
    {
        $code = '';
        for ($i = 0; $i < $length; $i++) {
            $code .= random_int(0, 9);
        }
        return $code;
    }
}
