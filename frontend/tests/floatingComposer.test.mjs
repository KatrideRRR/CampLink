import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

const css = read('../src/App.css');
const app = read('../src/App.tsx');

const floating = css.split(
    '/* CampLink: floating composer v1 */'
)[1];

test('mobile composer uses a floating rounded layout', () => {
    assert.ok(floating);

    assert.match(
        floating,
        /\.messenger\.is-mobile \.composer \{/
    );

    assert.match(floating, /border-radius: 24px/);
    assert.match(floating, /margin: 0 10px 6px/);
});

test('recording keeps a stable composer height', () => {
    assert.match(
        floating,
        /\.composer\.is-voice-recording \{/
    );

    assert.match(floating, /min-height: 46px/);
    assert.match(floating, /animation: none/);
});

test('scheduled dialog is outside the chat section', () => {
    const chatEnd = app.lastIndexOf('</section>');
    const dialog = app.indexOf(
        '{scheduledDialogOpen &&'
    );

    assert.ok(chatEnd >= 0);
    assert.ok(dialog > chatEnd);

    assert.match(
        floating,
        /\.scheduled-overlay \{/
    );

    assert.match(
        floating,
        /align-items: flex-end/
    );
});

test('long-press button is connected to scheduling', () => {
    assert.match(app, /<HoldToSendButton/);
    assert.match(app, /setScheduledDialogOpen\(true\)/);

    assert.doesNotMatch(
        app,
        /className="composer-schedule"/
    );

    assert.match(
        css,
        /\.composer button\.composer-send-hold/
    );
});
