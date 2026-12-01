import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

test('login opens password recovery', () => {
    const login = read('../src/components/LoginForm.tsx');
    const app = read('../src/App.tsx');

    assert.match(login, /Забыли пароль\?/);
    assert.match(login, /onForgotPassword/);
    assert.match(app, /<PasswordResetForm/);
    assert.match(app, /setPasswordResetOpen\(true\)/);
});

test('both email and SMS are available', () => {
    const form = read(
        '../src/components/PasswordResetForm.tsx'
    );

    assert.match(form, /'email' \| 'phone'/);
    assert.match(form, /password-reset\/email/);
    assert.match(form, /Получить код/);
    assert.match(form, /8-значный код/);
});

test('user chooses and confirms new password', () => {
    const form = read(
        '../src/components/PasswordResetForm.tsx'
    );

    assert.match(form, /password\.length < 12/);
    assert.match(form, /password !== confirmation/);
    assert.match(form, /newPassword: password/);
    assert.match(form, /Сменить пароль/);
});

test('resend and delivery errors are handled', () => {
    const form = read(
        '../src/components/PasswordResetForm.tsx'
    );

    assert.match(form, /resendWait/);
    assert.match(form, /response\.status === 503/);
    assert.match(form, /response\.status === 429/);
    assert.match(form, /Вернуться ко входу/);
});
