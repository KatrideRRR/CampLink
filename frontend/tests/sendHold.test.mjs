import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createSendHoldGesture,
    SEND_HOLD_MS,
} from '../src/services/send-hold.ts';

function setup() {
    const timers = new Map();
    let nextId = 0;
    let scheduled = 0;

    const clock = {
        schedule(callback, ms) {
            assert.equal(ms, SEND_HOLD_MS);
            const id = ++nextId;
            timers.set(id, callback);
            return id;
        },
        cancel(id) {
            timers.delete(id);
        },
    };

    const gesture = createSendHoldGesture(
        () => scheduled++,
        clock
    );

    return {
        gesture,
        fire() {
            for (const [id, callback] of timers) {
                timers.delete(id);
                callback();
            }
        },
        count: () => scheduled,
    };
}

test('short press sends normally', () => {
    const t = setup();

    t.gesture.down(100, 100, true);
    t.gesture.up();
    t.fire();

    assert.equal(t.count(), 0);
    assert.equal(t.gesture.consumeClick(), false);
});

test('long press opens scheduling once', () => {
    const t = setup();

    t.gesture.down(100, 100, true);
    t.fire();
    t.gesture.up();

    assert.equal(t.count(), 1);
    assert.equal(t.gesture.consumeClick(), true);
    assert.equal(t.gesture.consumeClick(), false);
});

test('drag cancels scheduled long press', () => {
    const t = setup();

    t.gesture.down(100, 100, true);
    assert.equal(t.gesture.move(150, 100), false);
    t.fire();

    assert.equal(t.count(), 0);
});

test('reply mode does not start scheduled send', () => {
    const t = setup();

    t.gesture.down(100, 100, false);
    t.fire();
    t.gesture.up();

    assert.equal(t.count(), 0);
    assert.equal(t.gesture.consumeClick(), false);
});
