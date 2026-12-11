<?php

return [
    // The method new users get unless they pick another.
    'default' => env('TWO_FACTOR_DEFAULT', 'totp'),

    'methods' => [
        'totp' => [
            'class' => \App\Auth\TwoFactor\TotpMethod::class,
            'window' => 1,
            'issuer' => env('APP_NAME', 'Acme'),
        ],
        'sms' => [
            'class' => \App\Auth\TwoFactor\SmsMethod::class,
            'ttl' => 300,
            'length' => 6,
        ],
        'email' => [
            'class' => \App\Auth\TwoFactor\EmailMethod::class,
            'ttl' => 600,
            'length' => 8,
        ],
    ],

    // Wrong codes before the account is locked for lockout_minutes.
    'max_attempts' => 5,
    'lockout_minutes' => 15,
];
