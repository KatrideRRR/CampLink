import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    hideOfflineMessageForUser,
    hideOfflineChatForUser,
    readOfflineMessages,
    saveOfflineMessages,
    replaceOfflineMessages,
} from '../src/services/offline.ts';

function storage() {
    const map = new Map();

    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => map.set(key, value),
        removeItem: key => map.delete(key),
    };
}

function msg(id) {
    return {
        id,
        senderId: 1,
        recipientId: 2,
        clientMessageId: `client-${id}`,
        text: `Сообщение ${id}`,
        createdAt: new Date(
            Date.UTC(2026, 11, 1, 12, 0, id)
        ).toISOString(),
    };
}

test('delete for me survives a stale message retry', () => {
    const db = storage();

    saveOfflineMessages(1, 2, [msg(1), msg(2)], db);
    hideOfflineMessageForUser(1, 2, 1, db);
    saveOfflineMessages(1, 2, [msg(1)], db);

    assert.deepEqual(
        readOfflineMessages(1, 2, db).map(x => x.id),
        [2]
    );
});

test('other participant keeps the message', () => {
    const db = storage();

    saveOfflineMessages(1, 2, [msg(1)], db);
    saveOfflineMessages(2, 1, [msg(1)], db);

    hideOfflineMessageForUser(1, 2, 1, db);

    assert.deepEqual(readOfflineMessages(1, 2, db), []);
    assert.equal(readOfflineMessages(2, 1, db).length, 1);
});

test('clearing chat survives old messages and new ones', () => {
    const db = storage();

    saveOfflineMessages(1, 2, [msg(1), msg(2)], db);
    hideOfflineChatForUser(1, 2, 2, db);

    saveOfflineMessages(
        1, 2,
        [msg(1), msg(2), msg(3)],
        db
    );

    assert.deepEqual(
        readOfflineMessages(1, 2, db).map(x => x.id),
        [3]
    );
});

test('server visibility restores after another device deletes', () => {
    const db = storage();

    saveOfflineMessages(
        1, 2,
        [msg(1), msg(2), msg(3)],
        db
    );

    const result = replaceOfflineMessages(
        1, 2,
        [msg(1), msg(2), msg(3)],
        db,
        {
            hiddenThroughMessageId: 1,
            hiddenMessageIds: [3],
        }
    );

    assert.deepEqual(result.map(x => x.id), [2]);

    saveOfflineMessages(
        1, 2,
        [msg(1), msg(3)],
        db
    );

    assert.deepEqual(
        readOfflineMessages(1, 2, db).map(x => x.id),
        [2]
    );
});

test('late server response cannot undo local hiding', () => {
    const db = storage();

    hideOfflineMessageForUser(1, 2, 1, db);

    replaceOfflineMessages(
        1, 2,
        [msg(1), msg(2)],
        db,
        {
            hiddenThroughMessageId: 0,
            hiddenMessageIds: [],
        }
    );

    assert.deepEqual(
        readOfflineMessages(1, 2, db).map(x => x.id),
        [2]
    );
});

test('React handles private and global deletion separately', () => {
    const app = readFileSync(
        new URL('../src/App.tsx', import.meta.url),
        'utf8'
    );

    assert.match(app, /socket\.on\('chat:hidden'/);
    assert.match(app, /socket\.on\('chat:cleared'/);
    assert.match(app, /socket\.on\('chat:deleted'/);
    assert.match(app, /hideOfflineMessageForUser\(/);
    assert.match(app, /hideOfflineChatForUser\(/);
    assert.match(app, /visibility\?: ChatVisibility/);
});
