import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

test('chat header has three separate islands', () => {
    const app = read('../src/App.tsx');

    assert.match(app, /className="mobile-back"/);
    assert.match(app, /className="chat-header-identity"/);
    assert.match(app, /className="chat-header-trailing"/);
    assert.match(app, /chat-header-avatar/);
});

test('back and chat action handlers remain connected', () => {
    const app = read('../src/App.tsx');

    assert.match(app, /onClick=\{returnToChats\}/);
    assert.match(app, /openChatDeletion\(selectedPeer.id\)/);
});

test('chat content scrolls behind floating glass header', () => {
    const css = read('../src/chat-header-islands.css');

    assert.match(css, /backdrop-filter:\s*blur/);
    assert.match(css, /position:\s*absolute/);
    assert.match(css, /chat-scroll-region \.message-list/);
    assert.match(css, /border:\s*0/);
});

test('full-screen layout accounts for iOS safe areas', () => {
    const css = read('../src/chat-header-islands.css');

    assert.match(css, /--camplink-nav-top:\s*0px/);
    assert.match(css, /--camplink-nav-bottom:\s*0px/);
    assert.match(css, /--camplink-glass-safe-top/);
    assert.match(css, /--camplink-glass-safe-bottom/);
    assert.match(css, /camplink-keyboard-open/);
});
