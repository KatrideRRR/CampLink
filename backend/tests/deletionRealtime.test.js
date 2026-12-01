import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io as connectClient } from 'socket.io-client';

import { createAppServer } from '../src/app.js';

function waitForEvent(socket, name) {
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            socket.off(name, receive);
            reject(new Error(`Missing event: ${name}`));
        }, 3000);

        function receive(payload) {
            clearTimeout(timeout);
            resolve(payload);
        }

        socket.once(name, receive);
    });
}

test('deletions synchronize only across owner devices', {
    timeout: 12000,
}, async t => {
    const { httpServer, io, store } = createAppServer({
        databasePath: ':memory:',
    });

    const owner = store.createUser(
        'owner', 'password-123456'
    );

    const peer = store.createUser(
        'peer', 'password-123456'
    );

    const message = store.saveMessage({
        senderId: peer.id,
        recipientId: owner.id,
        clientMessageId: randomUUID(),
        text: 'Personal message',
    }).message;

    const ownerToken = store.createSession(owner.id);
    const peerToken = store.createSession(peer.id);

    const clients = [];

    t.after(async () => {
        clients.forEach(socket => socket.disconnect());
        await new Promise(resolve => io.close(resolve));
        store.close();
    });

    await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(0, '127.0.0.1', resolve);
    });

    const base =
        `http://127.0.0.1:${httpServer.address().port}`;

    async function connect(token) {
        const socket = connectClient(base, {
            autoConnect: false,
            reconnection: false,
            transports: ['websocket'],
            auth: { token },
            extraHeaders: {
                Origin: 'capacitor://localhost',
            },
        });

        clients.push(socket);

        await new Promise((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('connect_error', reject);
            socket.connect();
        });

        return socket;
    }

    const ownerPhone = await connect(ownerToken);
    const ownerDesktop = await connect(ownerToken);
    const peerPhone = await connect(peerToken);

    const unexpected = [];

    peerPhone.on('chat:hidden', event => {
        unexpected.push(event);
    });

    peerPhone.on('chat:cleared', event => {
        unexpected.push(event);
    });

    const headers = {
        Authorization: `Bearer ${ownerToken}`,
    };

    // Delete one message for the owner.
    const phoneHidden = waitForEvent(
        ownerPhone, 'chat:hidden'
    );

    const desktopHidden = waitForEvent(
        ownerDesktop, 'chat:hidden'
    );

    const hiddenResponse = await fetch(
        `${base}/api/messages/${message.id}`,
        { method: 'DELETE', headers }
    );

    assert.equal(hiddenResponse.status, 200);

    const [phoneEvent, desktopEvent] =
        await Promise.all([
            phoneHidden,
            desktopHidden,
        ]);

    assert.deepEqual(phoneEvent, desktopEvent);
    assert.deepEqual(phoneEvent, {
        peerId: peer.id,
        messageId: message.id,
    });

    const historyResponse = await fetch(
        `${base}/api/messages/${peer.id}`,
        { headers }
    );

    const history = await historyResponse.json();

    assert.equal(historyResponse.status, 200);
    assert.deepEqual(history.messages, []);
    assert.deepEqual(
        history.visibility.hiddenMessageIds,
        [message.id]
    );

    // The other user still has the original message.
    assert.equal(
        store.getConversation(peer.id, owner.id).length,
        1
    );

    // Clear the entire chat on both owner devices.
    const phoneCleared = waitForEvent(
        ownerPhone, 'chat:cleared'
    );

    const desktopCleared = waitForEvent(
        ownerDesktop, 'chat:cleared'
    );

    const clearedResponse = await fetch(
        `${base}/api/chats/${peer.id}`,
        { method: 'DELETE', headers }
    );

    assert.equal(clearedResponse.status, 200);

    const [first, second] = await Promise.all([
        phoneCleared,
        desktopCleared,
    ]);

    assert.deepEqual(first, second);
    assert.equal(first.peerId, peer.id);
    assert.equal(
        first.hiddenThroughMessageId,
        message.id
    );

    // A new message starts a fresh visible history.
    const fresh = store.saveMessage({
        senderId: peer.id,
        recipientId: owner.id,
        clientMessageId: randomUUID(),
        text: 'New message',
    }).message;

    assert.deepEqual(
        store.getConversation(
            owner.id, peer.id
        ).map(item => item.id),
        [fresh.id]
    );

    assert.equal(
        store.getConversation(
            peer.id, owner.id
        ).length,
        2
    );

    await new Promise(resolve =>
        setTimeout(resolve, 50)
    );

    assert.deepEqual(unexpected, []);
});
