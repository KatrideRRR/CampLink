import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

const app = read('../src/App.tsx');
const css = read('../src/chat-composer-polish.css');
const native = read('../src/services/ios-native.ts');
const config = read('../capacitor.config.ts');
const voice = read('../src/components/VoiceRecordingBar.tsx');

test('iOS uses animated keyboard geometry', () => {
    assert.match(config, /resize: 'none'/);

    assert.match(
        native,
        /--camplink-keyboard-offset/
    );

    assert.match(
        css,
        /height 270ms/
    );

    assert.match(
        css,
        /--camplink-viewport-height/
    );
});

test('messages scroll behind the composer', () => {
    assert.match(app, /ref=\{composerRef\}/);
    assert.match(app, /ResizeObserver/);

    assert.match(
        css,
        /\.messenger\.is-mobile form\.composer \{/
    );

    assert.match(css, /position: absolute/);
    assert.match(css, /backdrop-filter: blur/);

    assert.match(
        css,
        /--camplink-composer-clearance/
    );
});

test('recording replaces input with live waveform', () => {
    assert.match(app, /<VoiceRecordingBar/);
    assert.match(app, /<textarea/);

    assert.match(
        app,
        /recordingVoice && voiceStreamRef\.current/
    );

    assert.match(voice, /smoothBars/);
    assert.match(voice, /roundRect/);
    assert.match(voice, /now - lastDraw >= 33/);

    assert.match(
        css,
        /camplink-wave-enter/
    );
});

test('attachments remain separate from message field', () => {
    const plus = app.indexOf('className="composer-attach"');
    const field = app.indexOf('className="composer-field"');

    assert.ok(plus >= 0);
    assert.ok(field > plus);
    assert.match(app, /<HoldToSendButton/);
});
