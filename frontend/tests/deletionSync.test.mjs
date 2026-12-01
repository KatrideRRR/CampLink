import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    readOfflineMessages,
    saveOfflineMessages,
    replaceOfflineMessages,
    recallOfflineMessage,
} from '../src/services/offline.ts';

function storage() {
    const data = new Map();

    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key),
    };
}

function message(id, text = `Сообщение ${id}`) {
    return {
        id,
        senderId: 1,
        recipientId: 2,
        clientMessageId: `message-${id}`,
        text,
        createdAt: new Date(
            Date.UTC(2026, 10, 20, 12, 0, id)
        ).toISOString(),
    };
}

const deletedAt = '2026-12-01T12:00:00.000Z';

test('recall persists across reload and old retries', () => {
    const db = storage();
    const original = message(1, 'Секретный текст');

    saveOfflineMessages(1, 2, [original], db);

    recallOfflineMessage(1, 2, 1, deletedAt, db);

    assert.equal(
        readOfflineMessages(1, 2, db)[0].text,
        'Сообщение удалено'
    );

    // Simulate an outdated socket event arriving afterward.
    saveOfflineMessages(1, 2, [original], db);

    assert.equal(
        readOfflineMessages(1, 2, db)[0].text,
        'Сообщение удалено'
    );

    const raw = db.getItem('camplink.offline.data.v1.1');

    assert.equal(raw.includes('Секретный текст'), false);
});

test('quoted recalled text is also redacted', () => {
    const db = storage();

    const reply = {
        ...message(2, 'Ответ'),
        replyToMessageId: 1,
        replyToText: 'Секретный текст',
    };

    saveOfflineMessages(
        1, 2,
        [message(1, 'Секретный текст'), reply],
        db
    );

    recallOfflineMessage(1, 2, 1, deletedAt, db);

    const messages = readOfflineMessages(1, 2, db);

    assert.equal(
        messages[1].replyToText,
        'Сообщение удалено'
    );

    assert.equal(
        db.getItem('camplink.offline.data.v1.1')
            .includes('Секретный текст'),
        false
    );
});

test('server history replaces stale cached history', () => {
    const db = storage();

    saveOfflineMessages(
        1, 2,
        [message(1), message(2)],
        db
    );

    const result = replaceOfflineMessages(
        1, 2,
        [message(3, 'Новое')],
        db
    );

    assert.deepEqual(
        result.map(item => item.id),
        [3]
    );

    assert.deepEqual(
        readOfflineMessages(1, 2, db).map(item => item.id),
        [3]
    );
});

test('a stale response cannot undo an observed recall', () => {
    const db = storage();

    recallOfflineMessage(1, 2, 1, deletedAt, db);

    const result = replaceOfflineMessages(
        1, 2,
        [message(1, 'Старый текст')],
        db
    );

    assert.equal(result[0].text, 'Сообщение удалено');

    assert.equal(
        readOfflineMessages(1, 2, db)[0].text,
        'Сообщение удалено'
    );
});

test('recall state belongs only to its user', () => {
    const db = storage();

    saveOfflineMessages(1, 2, [message(1)], db);
    saveOfflineMessages(2, 1, [message(1)], db);

    recallOfflineMessage(1, 2, 1, deletedAt, db);

    assert.equal(
        readOfflineMessages(1, 2, db)[0].text,
        'Сообщение удалено'
    );

    assert.equal(
        readOfflineMessages(2, 1, db)[0].text,
        'Сообщение 1'
    );
});

test('app handles server deletion and authoritative refresh', () => {
    const app = readFileSync(
        new URL('../src/App.tsx', import.meta.url),
        'utf8'
    );

    assert.match(app, /socket\.on\('chat:deleted'/);
    assert.match(app, /recallOfflineMessage\(/);
    assert.match(app, /replaceOfflineMessages\(/);
    assert.match(app, /deletedForAllAt/);
});
