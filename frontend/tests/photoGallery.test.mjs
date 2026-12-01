import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    resolveGallerySwipe,
    neighboringPhotos,
} from '../src/services/photo-gallery.ts';

const read = path => readFileSync(
    new URL(path, import.meta.url),
    'utf8'
);

test('swipe left moves to the next photo', () => {
    assert.equal(
        resolveGallerySwipe(250, 150, 100, 160),
        'next'
    );
});

test('swipe right moves to the previous photo', () => {
    assert.equal(
        resolveGallerySwipe(100, 150, 240, 150),
        'previous'
    );
});

test('small and vertical gestures do not switch photos', () => {
    assert.equal(
        resolveGallerySwipe(200, 150, 175, 155),
        null
    );

    assert.equal(
        resolveGallerySwipe(200, 100, 135, 250),
        null
    );
});

test('preloading includes current and adjacent photos', () => {
    assert.deepEqual(
        neighboringPhotos(['a', 'b', 'c'], 'b'),
        ['b', 'a', 'c']
    );

    assert.deepEqual(
        neighboringPhotos(['a', 'b'], 'a'),
        ['a', 'b']
    );
});

test('gallery uses authenticated media and portal', () => {
    const gallery = read('../src/components/PhotoGallery.tsx');
    const app = read('../src/App.tsx');
    const bubble = read('../src/components/MediaBubble.tsx');

    assert.match(gallery, /createPortal/);
    assert.match(gallery, /apiFetch/);
    assert.match(gallery, /resolveGallerySwipe/);

    assert.match(app, /galleryPhotoIds/);
    assert.match(app, /galleryIds=\{galleryPhotoIds\}/);
    assert.match(bubble, /<PhotoGallery/);
    assert.match(bubble, /<VoiceMessagePlayer url=\{url\}/);
});
