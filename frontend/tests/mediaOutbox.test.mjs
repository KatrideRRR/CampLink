import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import {
    enqueueMedia,
    listQueuedMedia,
    removeQueuedMedia,
} from '../src/services/media-outbox.ts';

function makeMedia(userId, id) {
    return {
        userId,
        peerId: 202,
        clientMessageId: id,
        kind: 'voice',
        blob: new Blob(['voice recording'], {
            type: 'audio/mp4',
        }),
        replyToMessageId: null,
        createdAt: new Date().toISOString(),
    };
}

test('voice survives persistent storage reload', async () => {
    const id = '11111111-1111-4111-8111-111111111111';

    await enqueueMedia(makeMedia(101, id));

    const restored = await listQueuedMedia(101);

    assert.equal(restored.length, 1);
    assert.equal(restored[0].clientMessageId, id);
    assert.equal(restored[0].kind, 'voice');
    assert.equal(
        await restored[0].blob.text(),
        'voice recording'
    );
});

test('queued media is isolated by user', async () => {
    const items = await listQueuedMedia(999);

    assert.equal(items.length, 0);
});

test('acknowledged media is removed from queue', async () => {
    const id = '11111111-1111-4111-8111-111111111111';

    await removeQueuedMedia(101, id);

    assert.equal((await listQueuedMedia(101)).length, 0);
});

test('empty media cannot enter the queue', async () => {
    const item = makeMedia(
        101,
        '22222222-2222-4222-8222-222222222222'
    );

    item.blob = new Blob([]);

    await assert.rejects(enqueueMedia(item));
});
