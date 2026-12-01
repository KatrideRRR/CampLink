import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    pauseOtherVoicePlayers,
    playNextVoice,
} from '../src/services/voice-playback.ts';

function makePlayers(count) {
    const players = [];

    const list = {
        querySelectorAll: () => players,
    };

    for (let i = 0; i < count; i++) {
        const audio = {
            paused: true,
            isConnected: true,
            playCalls: 0,
            pauseCalls: 0,
            closest: () => list,
            getAttribute: name =>
                name === 'src' ? `voice-${i}.m4a` : null,
            async play() {
                this.playCalls++;
                this.paused = false;
            },
            pause() {
                this.pauseCalls++;
                this.paused = true;
            },
        };

        players.push(audio);
    }

    return players;
}

test('starting one voice pauses another', () => {
    const voices = makePlayers(3);
    voices[0].paused = false;

    pauseOtherVoicePlayers(voices[1]);

    assert.equal(voices[0].pauseCalls, 1);
    assert.equal(voices[0].paused, true);
    assert.equal(voices[1].pauseCalls, 0);
});

test('completed voice starts the next voice', async () => {
    const voices = makePlayers(3);

    const started = await playNextVoice(voices[0]);

    assert.equal(started, true);
    assert.equal(voices[1].playCalls, 1);
    assert.equal(voices[2].playCalls, 0);
});

test('last voice does not restart playback', async () => {
    const voices = makePlayers(2);

    assert.equal(
        await playNextVoice(voices[1]),
        false
    );
    assert.equal(voices[0].playCalls, 0);
});

test('unmounted voice is never auto-played', async () => {
    const voices = makePlayers(2);
    voices[1].isConnected = false;

    assert.equal(
        await playNextVoice(voices[0]),
        false
    );
});

test('jump button is below the composer', () => {
    const app = readFileSync(
        new URL('../src/App.tsx', import.meta.url),
        'utf8'
    );

    const css = readFileSync(
        new URL('../src/chat-composer-polish.css', import.meta.url),
        'utf8'
    );

    const formClose = app.indexOf('</form>');
    const arrow = app.indexOf(
        'className="jump-to-bottom"'
    );

    assert.ok(arrow > formClose);

    const styles = css.split(
        '/* CampLink: footer arrow and keyboard gap v5 */'
    )[1];

    assert.ok(styles);
    assert.match(styles, /bottom: 4px/);
    assert.match(styles, /--camplink-nav-bottom: 0px/);
});
