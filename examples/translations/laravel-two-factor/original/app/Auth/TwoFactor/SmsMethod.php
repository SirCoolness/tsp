<?php

namespace App\Auth\TwoFactor;

use App\Models\User;
use App\Notifications\TwoFactorCode;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;

class SmsMethod extends TwoFactorMethod
{
    public function challenge(User $user): string
    {
        $code = $this->randomCode($this->config['length'] ?? 6);
        Cache::put($this->key($user), Hash::make($code), $this->config['ttl'] ?? 300);
        $user->notify(new TwoFactorCode($code, 'vonage'));
        return 'We sent a code to your phone ending ' . substr($user->phone, -2) . '.';
    }

    public function verify(User $user, string $code): bool
    {
        $hash = Cache::get($this->key($user));
        if (! $hash || ! Hash::check($code, $hash)) {
            return false;
        }
        Cache::forget($this->key($user));
        return true;
    }

    public function label(): string
    {
        return 'Text message';
    }

    protected function key(User $user): string
    {
        return "2fa:sms:{$user->id}";
    }
}
