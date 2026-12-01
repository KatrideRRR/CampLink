import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

const app = read('../src/App.tsx');
const css = read('../src/App.css');
const native = read('../src/services/ios-native.ts');

test('attachment is outside the message field', () => {
    const attach = app.indexOf(
        'className="composer-attach"'
    );

    const field = app.indexOf(
        'className="composer-field"'
    );

    const input = app.indexOf(
        'ref={composerInputRef}',
        field
    );

    const button = app.indexOf(
        '<HoldToSendButton',
        field
    );

    assert.ok(attach >= 0);
    assert.ok(field > attach);
    assert.ok(input > field);
    assert.ok(button > input);
});

test('compact composer contains voice and send controls', () => {
    const styles = css.split(
        '/* CampLink: floating composer v1 */'
    )[1];

    assert.ok(styles);
    assert.match(styles, /min-height: 46px/);
    assert.match(styles, /\.composer-field \{/);
    assert.match(styles, /min-height: 44px/);
    assert.match(styles, /border-radius: 24px/);
    assert.match(styles, /voice-record-bar/);

    assert.match(app, /<VoiceRecordingBar/);
    assert.match(app, /<HoldToSendButton/);
});

test('native iOS uses one viewport sizing system', () => {
    assert.match(
        native,
        /Capacitor\.isNativePlatform\(\)/
    );

    assert.match(
        native,
        /'--camplink-viewport-height',\s*'calc\(100dvh - var\(--camplink-keyboard-offset, 0px\)\)'/
    );

    assert.doesNotMatch(
        app,
        /followKeyboardAnimation/
    );

    assert.match(css, /height: 100dvh/);
});
