import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import {
    enqueueMedia,
    listQueuedMedia,
    removeQueuedMedia,
} from '../src/services/media-outbox.ts';

import {
    uploadQueuedMedia,
} from '../src/services/media-delivery.ts';

function item(userId, clientMessageId) {
    return {
        userId,
        peerId: 202,
        clientMessageId,
        kind: 'voice',
        blob: new Blob(['recording'], {
            type: 'audio/mp4',
        }),
        replyToMessageId: null,
        createdAt: new Date().toISOString(),
    };
}

function acknowledgement(value, overrides = {}) {
    return new Response(JSON.stringify({
        ok: true,
        message: {
            id: 501,
            senderId: value.userId,
            recipientId: value.peerId,
            clientMessageId: value.clientMessageId,
            media: { kind: value.kind },
            ...overrides,
        },
    }), {
        status: 201,
        headers: {
            'Content-Type': 'application/json',
        },
    });
}

test('confirmed upload removes only its own media', async () => {
    const queued = item(
        301,
        '33333333-3333-4333-8333-333333333333'
    );

    await enqueueMedia(queued);

    const message = await uploadQueuedMedia(
        queued,
        async (path, options) => {
            assert.match(path, /^\/api\/media\/send\?/);
            assert.equal(options.method, 'POST');
            assert.equal(
                await options.body.text(),
                'recording'
            );
            return acknowledgement(queued);
        },
        removeQueuedMedia
    );

    assert.equal(message.id, 501);
    assert.deepEqual(await listQueuedMedia(301), []);
});

test('connection loss keeps media for retry', async () => {
    const queued = item(
        302,
        '44444444-4444-4444-8444-444444444444'
    );

    await enqueueMedia(queued);

    await assert.rejects(
        uploadQueuedMedia(
            queued,
            async () => {
                throw new Error('Network disconnected');
            },
            removeQueuedMedia
        )
    );

    // Simulates reading the queue after an app restart.
    const [restored] = await listQueuedMedia(302);
    assert.equal(restored.clientMessageId, queued.clientMessageId);

    await uploadQueuedMedia(
        restored,
        async () => acknowledgement(restored),
        removeQueuedMedia
    );

    assert.deepEqual(await listQueuedMedia(302), []);
});

test('incorrect acknowledgement never deletes media', async () => {
    const queued = item(
        303,
        '55555555-5555-4555-8555-555555555555'
    );

    await enqueueMedia(queued);

    await assert.rejects(
        uploadQueuedMedia(
            queued,
            async () => acknowledgement(queued, {
                clientMessageId:
                    '66666666-6666-4666-8666-666666666666',
            }),
            removeQueuedMedia
        ),
        /Invalid media acknowledgement/
    );

    assert.equal(
        (await listQueuedMedia(303)).length,
        1
    );

    await removeQueuedMedia(
        queued.userId,
        queued.clientMessageId
    );
});

test('lost server response retries without duplicate message', async () => {
    const queued = item(
        304,
        '77777777-7777-4777-8777-777777777777'
    );

    await enqueueMedia(queued);

    const serverMessages = new Set();
    let attempts = 0;

    async function simulatedServer(path) {
        const url = new URL(
            path,
            'https://chat.camplink.ru'
        );

        const clientId =
            url.searchParams.get('clientMessageId');

        assert.equal(
            clientId,
            queued.clientMessageId
        );

        attempts += 1;

        // Simulates server-side idempotency.
        serverMessages.add(clientId);

        if (attempts === 1) {
            // Server accepted the file, but its response was lost.
            throw new Error('Connection lost after upload');
        }

        const response = acknowledgement(queued);

        return new Response(
            await response.text(),
            { status: 200 }
        );
    }

    await assert.rejects(
        uploadQueuedMedia(
            queued,
            simulatedServer,
            removeQueuedMedia
        )
    );

    const [restored] = await listQueuedMedia(304);

    assert.equal(
        restored.clientMessageId,
        queued.clientMessageId
    );

    await uploadQueuedMedia(
        restored,
        simulatedServer,
        removeQueuedMedia
    );

    assert.equal(attempts, 2);
    assert.equal(serverMessages.size, 1);
    assert.deepEqual(await listQueuedMedia(304), []);
});
