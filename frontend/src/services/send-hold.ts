export const SEND_HOLD_MS = 550;
export const SEND_HOLD_MOVE_PX = 14;

type Clock = {
    schedule: (callback: () => void, ms: number) => number;
    cancel: (id: number) => void;
};

const browserClock: Clock = {
    schedule: (callback, ms) =>
        window.setTimeout(callback, ms),
    cancel: id => window.clearTimeout(id),
};

export function createSendHoldGesture(
    onSchedule: () => void,
    clock: Clock = browserClock
) {
    let timer: number | null = null;
    let active = false;
    let startX = 0;
    let startY = 0;
    let suppressClick = false;

    function clearTimer() {
        if (timer !== null) {
            clock.cancel(timer);
            timer = null;
        }
    }

    return {
        down(x: number, y: number, canSchedule: boolean) {
            clearTimer();

            active = true;
            suppressClick = false;
            startX = x;
            startY = y;

            if (!canSchedule) return;

            timer = clock.schedule(() => {
                timer = null;

                if (!active) return;

                suppressClick = true;
                onSchedule();
            }, SEND_HOLD_MS);
        },

        move(x: number, y: number): boolean {
            if (!active) return false;

            if (
                Math.hypot(
                    x - startX,
                    y - startY
                ) > SEND_HOLD_MOVE_PX
            ) {
                clearTimer();
                active = false;
            }

            return active;
        },

        up() {
            clearTimer();
            active = false;
        },

        cancel() {
            clearTimer();
            active = false;
        },

        consumeClick(): boolean {
            const result = suppressClick;
            suppressClick = false;
            return result;
        },

        reset() {
            clearTimer();
            active = false;
            suppressClick = false;
        },
    };
}
