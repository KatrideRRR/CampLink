import {
    useEffect,
    useState,
    type FormEvent,
} from 'react';
import PhoneInput, {
    isValidPhoneNumber,
    type Value,
} from 'react-phone-number-input';
import ru from 'react-phone-number-input/locale/ru';
import flags from 'react-phone-number-input/flags';
import { apiFetch } from '../services/native-auth';
import './PasswordResetForm.css';

type Method = 'email' | 'phone';
type Step = 'request' | 'verify' | 'complete';

export function PasswordResetForm({
    onBack,
}: {
    onBack: () => void;
}) {
    const [method, setMethod] = useState<Method>('email');
    const [step, setStep] = useState<Step>('request');
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState<Value>();
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [resendWait, setResendWait] = useState(0);

    useEffect(() => {
        if (step !== 'verify' || resendWait <= 0) return;

        const timer = window.setTimeout(
            () => setResendWait(value => Math.max(0, value - 1)),
            1000
        );

        return () => window.clearTimeout(timer);
    }, [step, resendWait]);

    const endpoint = method === 'email'
        ? '/api/auth/password-reset/email'
        : '/api/auth/password-reset';

    const identifier = method === 'email'
        ? email.trim().toLowerCase()
        : phone ?? '';

    const payload = method === 'email'
        ? { email: identifier }
        : { phone: identifier };

    async function requestCode(event?: FormEvent) {
        event?.preventDefault();

        if (busy || (step === 'verify' && resendWait > 0)) {
            return;
        }

        setError('');

        if (
            method === 'email' &&
            (
                identifier.length > 254 ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)
            )
        ) {
            setError('Введите корректную почту');
            return;
        }

        if (
            method === 'phone' &&
            (!phone || !isValidPhoneNumber(phone))
        ) {
            setError('Проверьте номер телефона');
            return;
        }

        setBusy(true);

        try {
            const response = await apiFetch(
                `${endpoint}/start`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(payload),
                }
            );

            if (response.status === 503) {
                setError(
                    'Отправка пока не настроена или недоступна. ' +
                    'Попробуйте другой способ.'
                );
                return;
            }

            if (response.status === 429) {
                setError('Слишком много попыток. Попробуйте позже.');
                return;
            }

            if (!response.ok) {
                setError('Не удалось запросить код.');
                return;
            }

            setCode('');
            setStep('verify');
            setResendWait(60);
        } catch {
            setError('Нет соединения с сервером.');
        } finally {
            setBusy(false);
        }
    }

    async function confirm(event: FormEvent) {
        event.preventDefault();

        if (busy) return;

        setError('');

        if (!/^\d{8}$/.test(code)) {
            setError('Введите восьмизначный код');
            return;
        }

        if (password.length < 12 || password.length > 128) {
            setError('Пароль должен содержать 12–128 символов');
            return;
        }

        if (password !== confirmation) {
            setError('Пароли не совпадают');
            return;
        }

        setBusy(true);

        try {
            const response = await apiFetch(
                `${endpoint}/confirm`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        ...payload,
                        code,
                        newPassword: password,
                    }),
                }
            );

            if (response.status === 400) {
                setError(
                    'Неверный или просроченный код. ' +
                    'Проверьте его или запросите новый.'
                );
                return;
            }

            if (response.status === 429) {
                setError('Слишком много попыток. Попробуйте позже.');
                return;
            }

            if (!response.ok) {
                setError('Не удалось изменить пароль.');
                return;
            }

            setCode('');
            setPassword('');
            setConfirmation('');
            setStep('complete');
        } catch {
            setError('Нет соединения с сервером.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="password-reset-screen">
            <h2>Восстановление пароля</h2>

            {step === 'complete' ? (
                <div className="password-reset-form">
                    <p>
                        Пароль успешно изменён.
                        Войдите с новым паролем.
                    </p>
                    <button type="button" onClick={onBack}>
                        Вернуться ко входу
                    </button>
                </div>
            ) : step === 'request' ? (
                <form
                    className="password-reset-form"
                    onSubmit={event => void requestCode(event)}
                >
                    <p>Выберите, куда отправить код</p>

                    <div className="password-reset-method">
                        <button
                            type="button"
                            className={
                                method === 'email' ? 'selected' : ''
                            }
                            disabled={busy}
                            onClick={() => {
                                setMethod('email');
                                setError('');
                            }}
                        >
                            Email
                        </button>
                        <button
                            type="button"
                            className="password-reset-unavailable"
                            disabled
                            title="SMS-восстановление подключим позже"
                        >
                            SMS · скоро
                        </button>
                    </div>

                    {method === 'email' ? (
                        <input
                            type="email"
                            value={email}
                            onChange={event => setEmail(
                                event.target.value
                            )}
                            placeholder="Электронная почта"
                            aria-label="Электронная почта"
                            autoComplete="email"
                            maxLength={254}
                            required
                        />
                    ) : (
                        <PhoneInput
                            className="password-reset-phone"
                            defaultCountry="RU"
                            international
                            countryCallingCodeEditable={false}
                            labels={ru}
                            flags={flags}
                            value={phone}
                            onChange={setPhone}
                            placeholder="Номер телефона"
                            aria-label="Номер телефона"
                            autoComplete="tel"
                            required
                        />
                    )}

                    <button type="submit" disabled={busy}>
                        {busy ? 'Отправляем…' : 'Получить код'}
                    </button>
                </form>
            ) : (
                <form
                    className="password-reset-form"
                    onSubmit={event => void confirm(event)}
                >
                    <p>
                        Если учётная запись существует,
                        код отправлен на указанный
                        {method === 'email'
                            ? ' email.'
                            : ' номер телефона.'}
                    </p>

                    <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={code}
                        onChange={event => setCode(
                            event.target.value
                                .replace(/\D/g, '')
                                .slice(0, 8)
                        )}
                        placeholder="8-значный код"
                        aria-label="Код восстановления"
                        maxLength={8}
                        required
                    />

                    <input
                        type="password"
                        autoComplete="new-password"
                        value={password}
                        onChange={event => setPassword(
                            event.target.value
                        )}
                        placeholder="Новый пароль"
                        aria-label="Новый пароль"
                        minLength={12}
                        maxLength={128}
                        required
                    />

                    <input
                        type="password"
                        autoComplete="new-password"
                        value={confirmation}
                        onChange={event => setConfirmation(
                            event.target.value
                        )}
                        placeholder="Повторите пароль"
                        aria-label="Подтверждение пароля"
                        minLength={12}
                        maxLength={128}
                        required
                    />

                    <button type="submit" disabled={busy}>
                        {busy ? 'Сохраняем…' : 'Сменить пароль'}
                    </button>

                    <button
                        type="button"
                        className="password-reset-secondary"
                        disabled={busy || resendWait > 0}
                        onClick={() => void requestCode()}
                    >
                        {resendWait > 0
                            ? `Повторная отправка через ${resendWait} с`
                            : 'Отправить код повторно'}
                    </button>

                    <button
                        type="button"
                        className="password-reset-secondary"
                        disabled={busy}
                        onClick={() => {
                            setStep('request');
                            setCode('');
                            setError('');
                        }}
                    >
                        Выбрать другой способ
                    </button>
                </form>
            )}

            {error && (
                <p className="password-reset-error" role="alert">
                    {error}
                </p>
            )}

            {step !== 'complete' && (
                <button
                    type="button"
                    className="password-reset-back"
                    disabled={busy}
                    onClick={onBack}
                >
                    Вернуться ко входу
                </button>
            )}
        </div>
    );
}
