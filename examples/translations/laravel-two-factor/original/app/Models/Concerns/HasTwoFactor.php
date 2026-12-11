<?php

namespace App\Models\Concerns;

use App\Auth\TwoFactor\TwoFactorManager;
use App\Auth\TwoFactor\TwoFactorMethod;
use Illuminate\Support\Facades\RateLimiter;

trait HasTwoFactor
{
    public static function bootHasTwoFactor(): void
    {
        static::creating(function ($user) {
            $user->two_factor_method ??= config('twofactor.default');
        });
    }

    public function twoFactor(): TwoFactorMethod
    {
        return app(TwoFactorManager::class)->method($this->two_factor_method);
    }

    public function hasTwoFactorEnabled(): bool
    {
        return ! is_null($this->two_factor_confirmed_at);
    }

    public function attemptTwoFactor(string $code): bool
    {
        $key = 'two-factor:' . $this->id;
        if (RateLimiter::tooManyAttempts($key, config('twofactor.max_attempts'))) {
            return false;
        }
        if ($this->twoFactor()->verify($this, $code)) {
            RateLimiter::clear($key);
            return true;
        }
        RateLimiter::hit($key, config('twofactor.lockout_minutes') * 60);
        return false;
    }
}
