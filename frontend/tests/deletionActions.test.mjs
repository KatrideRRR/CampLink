import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

test('deletion sheet provides safe choices', () => {
    const sheet = read('../src/components/DeleteActionSheet.tsx');

    assert.match(sheet, /Удалить у себя/);
    assert.match(sheet, /Удалить у всех/);
    assert.match(sheet, /Удалить чат/);
    assert.match(sheet, /allowDeleteForAll/);
    assert.match(sheet, /aria-modal="true"/);
});

test('message menu opens deletion sheet', () => {
    const app = read('../src/App.tsx');

    assert.match(app, /openMessageDeletion/);
    assert.match(app, /className="reaction-delete"/);
    assert.match(app, /<DeleteActionSheet/);
    assert.match(app, /className="reaction-picker"/);
});

test('deletion uses authenticated API requests', () => {
    const app = read('../src/App.tsx');

    assert.match(app, /async function performDeletion/);
    assert.match(app, /method: 'DELETE'/);
    assert.ok(app.includes('/api/chats'));
    assert.ok(app.includes('/api/messages'));
    assert.match(app, /hideOfflineMessageForUser/);
    assert.match(app, /hideOfflineChatForUser/);
    assert.match(app, /recallOfflineMessage/);
});

test('chat menu and deleted-message safeguards exist', () => {
    const app = read('../src/App.tsx');
    const timeline = read('../src/services/timeline.ts');

    assert.match(app, /className="chat-more-button"/);
    assert.match(app, /openChatDeletion/);
    assert.match(app, /!confirmedMessage.deletedForAllAt/);
    assert.match(timeline, /deletedForAllAt/);
});
