<?php

namespace App\Auth\TwoFactor;

use App\Models\User;
use App\Notifications\TwoFactorCode;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;

class EmailMethod extends TwoFactorMethod
{
    public function challenge(User $user): string
    {
        $code = $this->randomCode($this->config['length'] ?? 8);
        Cache::put($this->key($user), Hash::make($code), $this->config['ttl'] ?? 600);
        $user->notify(new TwoFactorCode($code, 'mail'));
        return 'We emailed a code to ' . $user->maskedEmail() . '.';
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
        return 'Email';
    }

    protected function key(User $user): string
    {
        return "2fa:email:{$user->id}";
    }
}
