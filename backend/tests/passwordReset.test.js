import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/app.js';

async function setup(t, sms) {
    const server = createAppServer({
        databasePath: ':memory:',
        sendPasswordResetSms: sms,
    });

    server.store.registerUser({
        displayName: 'Reset Test',
        email: 'reset@example.com',
        phone: '+79123456789',
        password: 'original-password-123',
    });

    await new Promise((resolve, reject) => {
        server.httpServer.once('error', reject);
        server.httpServer.listen(
            0, '127.0.0.1', resolve
        );
    });

    t.after(async () => {
        await new Promise(resolve =>
            server.io.close(resolve)
        );
        server.store.close();
    });

    const base =
        `http://127.0.0.1:${server.httpServer.address().port}`;

    async function post(path, body) {
        return fetch(base + path, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'capacitor://localhost',
            },
            body: JSON.stringify(body),
        });
    }

    return { ...server, base, post };
}

test('SMS reset changes password and revokes sessions', {
    timeout: 15000,
}, async t => {
    const delivered = [];
    const { store, base, post } = await setup(
        t,
        async data => {
            delivered.push(data);
        }
    );

    const user = store.verifyCredentials(
        '+79123456789',
        'original-password-123'
    );

    assert.ok(user);

    const previousSession = store.createSession(user.id);

    const start = await post(
        '/api/auth/password-reset/start',
        { phone: '+79123456789' }
    );

    assert.equal(start.status, 200);
    assert.deepEqual(await start.json(), { ok: true });

    assert.equal(delivered.length, 1);
    assert.match(delivered[0].code, /^\d{8}$/);

    const wrong = await post(
        '/api/auth/password-reset/confirm',
        {
            phone: '+79123456789',
            code: 'abcdefgh',
            newPassword: 'new-secure-password-123',
        }
    );

    assert.equal(wrong.status, 400);

    const confirmed = await post(
        '/api/auth/password-reset/confirm',
        {
            phone: '+79123456789',
            code: delivered[0].code,
            newPassword: 'new-secure-password-123',
        }
    );

    assert.equal(confirmed.status, 200);

    assert.equal(
        store.verifyCredentials(
            '+79123456789',
            'original-password-123'
        ),
        null
    );

    assert.ok(
        store.verifyCredentials(
            '+79123456789',
            'new-secure-password-123'
        )
    );

    const oldSession = await fetch(
        `${base}/api/auth/me`,
        {
            headers: {
                Authorization: `Bearer ${previousSession}`,
                Origin: 'capacitor://localhost',
            },
        }
    );

    assert.equal(oldSession.status, 401);

    const replay = await post(
        '/api/auth/password-reset/confirm',
        {
            phone: '+79123456789',
            code: delivered[0].code,
            newPassword: 'another-secure-password',
        }
    );

    assert.equal(replay.status, 400);
});

test('unknown phone does not reveal account existence', {
    timeout: 10000,
}, async t => {
    const delivered = [];
    const { post } = await setup(
        t,
        async data => delivered.push(data)
    );

    const unknown = await post(
        '/api/auth/password-reset/start',
        { phone: '+79123450000' }
    );

    assert.equal(unknown.status, 200);
    assert.deepEqual(await unknown.json(), { ok: true });
    assert.equal(delivered.length, 0);
});

test('resend cooldown and five failed attempts', {
    timeout: 15000,
}, async t => {
    const delivered = [];
    const { post } = await setup(
        t,
        async data => delivered.push(data)
    );

    for (let i = 0; i < 2; i++) {
        const response = await post(
            '/api/auth/password-reset/start',
            { phone: '+79123456789' }
        );
        assert.equal(response.status, 200);
    }

    assert.equal(delivered.length, 1);

    const code = delivered[0].code;
    const wrongCode =
        code === '00000000'
            ? '00000001'
            : '00000000';

    for (let i = 0; i < 5; i++) {
        const response = await post(
            '/api/auth/password-reset/confirm',
            {
                phone: '+79123456789',
                code: wrongCode,
                newPassword: 'new-secure-password-123',
            }
        );

        assert.equal(response.status, 400);
    }

    const locked = await post(
        '/api/auth/password-reset/confirm',
        {
            phone: '+79123456789',
            code,
            newPassword: 'new-secure-password-123',
        }
    );

    assert.equal(locked.status, 400);
});
