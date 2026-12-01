import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    resolveChatViewportHeight,
} from '../src/services/viewport-geometry.ts';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

test('keyboard animation follows the real viewport', () => {
    const height = resolveChatViewportHeight({
        visibleHeight: 840,
        expandedHeight: 860,
        nativeKeyboardHeight: 360,
        keyboardSettled: false,
    });

    assert.equal(height, 840);
});

test('native fallback applies after keyboard settles', () => {
    const height = resolveChatViewportHeight({
        visibleHeight: 840,
        expandedHeight: 860,
        nativeKeyboardHeight: 360,
        keyboardSettled: true,
    });

    assert.equal(height, 500);

    const alreadyResized = resolveChatViewportHeight({
        visibleHeight: 490,
        expandedHeight: 860,
        nativeKeyboardHeight: 360,
        keyboardSettled: true,
    });

    assert.equal(alreadyResized, 490);
});

test('keyboard hide can expand the viewport smoothly', () => {
    const height = resolveChatViewportHeight({
        visibleHeight: 700,
        expandedHeight: 860,
        nativeKeyboardHeight: 360,
        keyboardSettled: false,
    });

    assert.equal(height, 700);
});

test('native lifecycle and CSS use phase-aware sizing', () => {
    const native = read('../src/services/ios-native.ts');
    const css = read('../src/App.css');

    assert.match(
        native,
        /keyboardSettled = false/
    );

    assert.match(
        native,
        /resolveChatViewportHeight/
    );

    assert.match(
        native,
        /info\.keyboardHeight,\s*true/
    );

    const stableStyles = css.split(
        '/* CampLink: stable iOS keyboard viewport v2 */'
    )[1];

    assert.ok(stableStyles);
    assert.match(stableStyles, /transition: none/);
    assert.match(
        stableStyles,
        /--camplink-nav-bottom: 0px/
    );
});
