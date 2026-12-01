import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { createStore } from '../src/store.js';
import { createAppServer } from '../src/app.js';

function setup(store) {
    const akim = store.createUser(
        'akim', 'password-123456'
    );

    const emir = store.createUser(
        'emir', 'password-123456'
    );

    const outsider = store.createUser(
        'outsider', 'password-123456'
    );

    return { akim, emir, outsider };
}

function send(store, sender, recipient, text) {
    return store.saveMessage({
        senderId: sender.id,
        recipientId: recipient.id,
        clientMessageId: randomUUID(),
        text,
    }).message;
}

test('delete for me does not affect the other user', () => {
    const store = createStore(':memory:');

    try {
        const { akim, emir, outsider } = setup(store);
        const message = send(
            store, akim, emir, 'Личное сообщение'
        );

        assert.equal(
            store.hideMessageForUser(
                outsider.id, message.id
            ),
            null
        );

        assert.ok(
            store.hideMessageForUser(
                akim.id, message.id
            )
        );

        // Repeated deletion must be safe.
        assert.ok(
            store.hideMessageForUser(
                akim.id, message.id
            )
        );

        assert.equal(
            store.getConversation(akim.id, emir.id).length,
            0
        );

        assert.equal(
            store.getConversation(emir.id, akim.id).length,
            1
        );
    } finally {
        store.close();
    }
});

test('hidden chat returns only when a new message arrives', () => {
    const store = createStore(':memory:');

    try {
        const { akim, emir } = setup(store);

        store.addContact(akim.id, emir.id);

        send(store, akim, emir, 'Первое');
        send(store, emir, akim, 'Второе');

        assert.ok(
            store.hideChatForUser(akim.id, emir.id)
        );

        assert.equal(
            store.getConversation(akim.id, emir.id).length,
            0
        );

        assert.equal(
            store.listChats(akim.id).some(
                peer => peer.id === emir.id
            ),
            false
        );

        assert.equal(
            store.getConversation(emir.id, akim.id).length,
            2
        );

        send(store, emir, akim, 'Новое сообщение');

        assert.deepEqual(
            store.getConversation(
                akim.id, emir.id
            ).map(item => item.text),
            ['Новое сообщение']
        );

        assert.ok(
            store.listChats(akim.id).some(
                peer => peer.id === emir.id
            )
        );
    } finally {
        store.close();
    }
});

test('message and chat deletion APIs require authorization', async t => {
    const { httpServer, io, store } = createAppServer({
        databasePath: ':memory:',
    });

    t.after(async () => {
        await new Promise(resolve => io.close(resolve));
        store.close();
    });

    const { akim, emir, outsider } = setup(store);
    const message = send(
        store, akim, emir, 'Проверка API'
    );

    const akimToken = store.createSession(akim.id);
    const outsiderToken = store.createSession(outsider.id);

    await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(0, '127.0.0.1', resolve);
    });

    const base =
        `http://127.0.0.1:${httpServer.address().port}`;

    const request = (path, token) => fetch(base + path, {
        method: 'DELETE',
        headers: token
            ? { Authorization: `Bearer ${token}` }
            : {},
    });

    assert.equal(
        (await request(`/api/messages/${message.id}`)).status,
        401
    );

    assert.equal(
        (await request(
            `/api/messages/${message.id}`,
            outsiderToken
        )).status,
        404
    );

    assert.equal(
        (await request(
            '/api/messages/invalid',
            akimToken
        )).status,
        400
    );

    const deleted = await request(
        `/api/messages/${message.id}`,
        akimToken
    );

    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).scope, 'me');

    const history = await fetch(
        `${base}/api/messages/${emir.id}`,
        {
            headers: {
                Authorization: `Bearer ${akimToken}`,
            },
        }
    );

    assert.deepEqual(
        (await history.json()).messages,
        []
    );

    const hidden = await request(
        `/api/chats/${emir.id}`,
        akimToken
    );

    assert.equal(hidden.status, 200);
    assert.equal((await hidden.json()).ok, true);
});
