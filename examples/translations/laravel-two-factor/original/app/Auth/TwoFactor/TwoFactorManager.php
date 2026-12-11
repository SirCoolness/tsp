<?php

namespace App\Auth\TwoFactor;

use InvalidArgumentException;

class TwoFactorManager
{
    /** @var array<string, TwoFactorMethod> */
    protected array $resolved = [];

    public function method(?string $name = null): TwoFactorMethod
    {
        $name = $name ?: config('twofactor.default');

        if (isset($this->resolved[$name])) {
            return $this->resolved[$name];
        }

        $config = config("twofactor.methods.{$name}");
        if (! $config) {
            throw new InvalidArgumentException("Two-factor method [{$name}] is not configured.");
        }

        $class = $config['class'];
        if (! is_subclass_of($class, TwoFactorMethod::class)) {
            throw new InvalidArgumentException("[{$class}] is not a two-factor method.");
        }

        return $this->resolved[$name] = $class::make($config);
    }

    public function names(): array
    {
        return array_keys(config('twofactor.methods'));
    }
}
