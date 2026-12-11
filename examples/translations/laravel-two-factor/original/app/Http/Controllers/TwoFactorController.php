<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class TwoFactorController extends Controller
{
    public function show(Request $request)
    {
        $user = User::findOrFail($request->session()->get('login.id'));
        $message = $user->twoFactor()->challenge($user);
        return view('auth.two-factor', ['message' => $message, 'method' => $user->twoFactor()->label()]);
    }

    public function store(Request $request)
    {
        $request->validate(['code' => 'required|string|max:12']);
        $user = User::findOrFail($request->session()->get('login.id'));

        if (! $user->attemptTwoFactor($request->input('code'))) {
            return back()->withErrors(['code' => 'That code is not right, or you have tried too many times.']);
        }

        $request->session()->forget('login.id');
        Auth::login($user, $request->session()->pull('login.remember', false));
        return redirect()->intended('/dashboard');
    }
}
