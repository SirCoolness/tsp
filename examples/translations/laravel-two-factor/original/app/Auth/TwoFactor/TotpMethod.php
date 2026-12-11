<?php

namespace App\Auth\TwoFactor;

use App\Models\User;
use PragmaRX\Google2FA\Google2FA;

class TotpMethod extends TwoFactorMethod
{
    public function challenge(User $user): string
    {
        return 'Enter the code from your authenticator app.';
    }

    public function verify(User $user, string $code): bool
    {
        $secret = decrypt($user->two_factor_secret);
        return (new Google2FA())->verifyKey($secret, $code, $this->config['window'] ?? 1);
    }

    public function label(): string
    {
        return 'Authenticator app';
    }
}
