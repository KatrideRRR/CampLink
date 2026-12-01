import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
    mkdtempSync,
    writeFileSync,
    existsSync,
    rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStore } from '../src/store.js';
import { createAppServer } from '../src/app.js';

function users(store) {
    return {
        author: store.createUser(
            'author', 'password-123456'
        ),
        reader: store.createUser(
            'reader', 'password-123456'
        ),
        stranger: store.createUser(
            'stranger', 'password-123456'
        ),
    };
}

test('recall redacts content for both participants', () => {
    const store = createStore(':memory:');

    try {
        const { author, reader, stranger } = users(store);
        const clientMessageId = randomUUID();

        const original = store.saveMessage({
            senderId: author.id,
            recipientId: reader.id,
            clientMessageId,
            text: 'Секретное сообщение',
        }).message;

        const reply = store.saveMessage({
            senderId: reader.id,
            recipientId: author.id,
            clientMessageId: randomUUID(),
            text: 'Получено',
            replyToMessageId: original.id,
        }).message;

        assert.equal(
            store.recallMessageForAll(stranger.id, original.id),
            null
        );

        const recalled = store.recallMessageForAll(
            author.id,
            original.id
        );

        assert.equal(recalled.changed, true);

        for (const [userId, peerId] of [
            [author.id, reader.id],
            [reader.id, author.id],
        ]) {
            const history = store.getConversation(userId, peerId);

            const message = history.find(
                item => item.id === original.id
            );

            assert.equal(
                message.text,
                'Сообщение удалено'
            );
            assert.ok(message.deletedForAllAt);

            const quoted = history.find(
                item => item.id === reply.id
            );

            assert.equal(
                quoted.replyToText,
                'Сообщение удалено'
            );
        }

        const repeated = store.recallMessageForAll(
            author.id,
            original.id
        );

        assert.equal(repeated.changed, false);
        assert.equal(
            repeated.deletedForAllAt,
            recalled.deletedForAllAt
        );
    } finally {
        store.close();
    }
});

test('offline retry cannot restore recalled text', () => {
    const store = createStore(':memory:');

    try {
        const { author, reader } = users(store);
        const clientMessageId = randomUUID();

        const payload = {
            senderId: author.id,
            recipientId: reader.id,
            clientMessageId,
            text: 'Исходный текст',
        };

        const first = store.saveMessage(payload);

        store.recallMessageForAll(
            author.id,
            first.message.id
        );

        const retry = store.saveMessage(payload);

        assert.equal(retry.created, false);
        assert.equal(
            retry.message.text,
            'Сообщение удалено'
        );

        assert.throws(() =>
            store.saveMessage({
                ...payload,
                text: 'Подменённый текст',
            })
        );
    } finally {
        store.close();
    }
});

test('API revokes media and prevents unauthorized recall', async t => {
    const mediaDirectory = mkdtempSync(
        join(tmpdir(), 'camplink-recall-')
    );

    const { httpServer, io, store } = createAppServer({
        databasePath: ':memory:',
        mediaDirectory,
    });

    t.after(async () => {
        await new Promise(resolve => io.close(resolve));
        store.close();
        rmSync(mediaDirectory, {
            recursive: true,
            force: true,
        });
    });

    const { author, reader, stranger } = users(store);

    const mediaId = randomUUID();
    const fileName = `${mediaId}.png`;
    const path = join(mediaDirectory, fileName);

    writeFileSync(path, Buffer.from([1, 2, 3]));

    const result = store.saveMediaMessage({
        senderId: author.id,
        recipientId: reader.id,
        clientMessageId: randomUUID(),
        mediaId,
        kind: 'image',
        mimeType: 'image/png',
        fileName,
        bytes: 3,
    });

    const authorToken = store.createSession(author.id);
    const readerToken = store.createSession(reader.id);
    const strangerToken = store.createSession(stranger.id);

    await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(0, '127.0.0.1', resolve);
    });

    const base =
        `http://127.0.0.1:${httpServer.address().port}`;

    const remove = token => fetch(
        `${base}/api/messages/${result.message.id}/all`,
        {
            method: 'DELETE',
            headers: token
                ? { Authorization: `Bearer ${token}` }
                : {},
        }
    );

    assert.equal((await remove(null)).status, 401);
    assert.equal(
        (await remove(strangerToken)).status,
        404
    );
    assert.equal(
        (await remove(readerToken)).status,
        404
    );

    const response = await remove(authorToken);

    assert.equal(response.status, 200);
    assert.equal((await response.json()).changed, true);

    assert.equal(existsSync(path), false);

    assert.equal(
        store.getMediaForUser(reader.id, mediaId),
        null
    );

    const mediaResponse = await fetch(
        `${base}/api/media/${mediaId}`,
        {
            headers: {
                Authorization: `Bearer ${readerToken}`,
            },
        }
    );

    assert.equal(mediaResponse.status, 404);

    const retry = await remove(authorToken);
    assert.equal(retry.status, 200);
    assert.equal((await retry.json()).changed, false);
});
