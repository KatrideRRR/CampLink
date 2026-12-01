import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

const css = read('../src/chat-composer-polish.css');
const app = read('../src/App.tsx');
const voice = read('../src/components/VoiceMessagePlayer.tsx');

const finishing = css.split(
    '/* CampLink: edge-to-edge chat and compact voice v4 */'
)[1];

test('mobile chat reaches the screen bottom', () => {
    assert.ok(finishing);

    assert.match(
        finishing,
        /\.messenger\.is-mobile \.chat,/
    );

    assert.match(finishing, /bottom: 0/);
    assert.match(
        finishing,
        /--camplink-nav-bottom/
    );
});

test('voice bubbles are compact', () => {
    assert.match(finishing, /252px/);
    assert.match(finishing, /min-height: 54px/);
    assert.match(finishing, /38px/);

    assert.match(
        voice,
        /className="voice-player-toggle"/
    );
});

test('voice time and reactions have separate space', () => {
    assert.match(
        finishing,
        /\.message\.voice-only > small \{/
    );

    assert.match(
        finishing,
        /position: static/
    );

    assert.match(
        finishing,
        /\.message\.voice-only \.message-reactions/
    );
});

test('plus opens native photo chooser directly', () => {
    assert.match(
        app,
        /galleryInputRef\.current\?\.click\(\)/
    );

    assert.doesNotMatch(
        app,
        /mediaMenuOpen/
    );

    assert.doesNotMatch(
        app,
        /className="composer-menu"/
    );

    assert.match(
        app,
        /void choosePhoto\(file\)/
    );
});
