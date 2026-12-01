/**
 * Voice playback stays scoped to the currently rendered chat.
 * No global player state or server changes are required.
 */

function playersInChat(
    current: HTMLAudioElement
): HTMLAudioElement[] {
    const list = current.closest('.message-list');

    if (!list) return [];

    return Array.from(
        list.querySelectorAll<HTMLAudioElement>(
            '.voice-player audio'
        )
    );
}

export function pauseOtherVoicePlayers(
    current: HTMLAudioElement
): void {
    for (const player of playersInChat(current)) {
        if (player !== current && !player.paused) {
            player.pause();
        }
    }
}

export async function playNextVoice(
    current: HTMLAudioElement
): Promise<boolean> {
    const players = playersInChat(current);
    const index = players.indexOf(current);

    if (index < 0) return false;

    const next = players[index + 1];

    // Never attempt playback of an unloaded or removed voice.
    if (
        !next ||
        !next.isConnected ||
        !next.getAttribute('src')
    ) {
        return false;
    }

    try {
        await next.play();
        return true;
    } catch {
        // Autoplay may be rejected by the browser.
        // Leave the next message ready for manual playback.
        return false;
    }
}
