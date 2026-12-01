import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/app.js';

async function setup(
    t, sent, allowedEmails = ['reset@example.com']
) {
    const server = createAppServer({
        databasePath: ':memory:',
        passwordResetAllowedEmails: allowedEmails,
        sendPasswordResetEmail: async data => {
            sent.push(data);
        },
    });

    const user = server.store.registerUser({
        displayName: 'Email Reset Test',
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

    return { ...server, user, post };
}

test('email reset changes password and invalidates sessions', {
    timeout: 15000,
}, async t => {
    const sent = [];
    const { store, user, post } = await setup(t, sent);
    const oldSession = store.createSession(user.id);

    const start = await post(
        '/api/auth/password-reset/email/start',
        { email: 'RESET@EXAMPLE.COM' }
    );

    assert.equal(start.status, 200);
    assert.deepEqual(await start.json(), { ok: true });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].email, 'reset@example.com');
    assert.match(sent[0].code, /^\d{8}$/);

    const confirmed = await post(
        '/api/auth/password-reset/email/confirm',
        {
            email: 'reset@example.com',
            code: sent[0].code,
            newPassword: 'new-password-123456',
        }
    );

    assert.equal(confirmed.status, 200);

    assert.equal(
        store.verifyCredentials(
            'reset@example.com',
            'original-password-123'
        ),
        null
    );

    assert.ok(
        store.verifyCredentials(
            'reset@example.com',
            'new-password-123456'
        )
    );

    assert.equal(
        store.getSessionUser(oldSession),
        null
    );

    const reused = await post(
        '/api/auth/password-reset/email/confirm',
        {
            email: 'reset@example.com',
            code: sent[0].code,
            newPassword: 'another-password-123',
        }
    );

    assert.equal(reused.status, 400);
});

test('unknown email is not disclosed', {
    timeout: 10000,
}, async t => {
    const sent = [];
    const { post } = await setup(t, sent);

    const response = await post(
        '/api/auth/password-reset/email/start',
        { email: 'unknown@example.com' }
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(sent.length, 0);
});

test('email reset enforces cooldown and wrong-code limit', {
    timeout: 15000,
}, async t => {
    const sent = [];
    const { post } = await setup(t, sent);

    for (let i = 0; i < 2; i++) {
        const response = await post(
            '/api/auth/password-reset/email/start',
            { email: 'reset@example.com' }
        );
        assert.equal(response.status, 200);
    }

    assert.equal(sent.length, 1);

    const wrongCode =
        sent[0].code === '00000000'
            ? '00000001'
            : '00000000';

    for (let i = 0; i < 5; i++) {
        const result = await post(
            '/api/auth/password-reset/email/confirm',
            {
                email: 'reset@example.com',
                code: wrongCode,
                newPassword: 'new-password-123456',
            }
        );

        assert.equal(result.status, 400);
    }

    const locked = await post(
        '/api/auth/password-reset/email/confirm',
        {
            email: 'reset@example.com',
            code: sent[0].code,
            newPassword: 'new-password-123456',
        }
    );

    assert.equal(locked.status, 400);
});

test('unverified email cannot recover an account', {
    timeout: 10000,
}, async t => {
    const sent = [];
    const { post, store } = await setup(t, sent, []);

    const response = await post(
        '/api/auth/password-reset/email/start',
        { email: 'reset@example.com' }
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(sent.length, 0);

    const confirm = await post(
        '/api/auth/password-reset/email/confirm',
        {
            email: 'reset@example.com',
            code: '00000000',
            newPassword: 'new-password-123456',
        }
    );

    assert.equal(confirm.status, 400);

    assert.ok(
        store.verifyCredentials(
            'reset@example.com',
            'original-password-123'
        )
    );
});
