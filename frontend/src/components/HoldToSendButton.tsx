import {
    useEffect,
    useState,
    type PointerEvent,
    type MouseEvent,
} from 'react';

import {
    createSendHoldGesture,
} from '../services/send-hold';

type Props = {
    disabled: boolean;
    canSchedule: boolean;
    onSchedule: () => void;
};

export function HoldToSendButton({
    disabled,
    canSchedule,
    onSchedule,
}: Props) {
    const [holding, setHolding] = useState(false);

    const [gesture] = useState(() =>
        createSendHoldGesture(() => {
            setHolding(false);
            onSchedule();
        })
    );

    useEffect(() => {
        return () => gesture.reset();
    }, [gesture]);

    function pointerDown(
        event: PointerEvent<HTMLButtonElement>
    ) {
        if (
            disabled ||
            !event.isPrimary ||
            event.button !== 0
        ) {
            return;
        }

        gesture.down(
            event.clientX,
            event.clientY,
            canSchedule
        );

        setHolding(canSchedule);
    }

    function pointerMove(
        event: PointerEvent<HTMLButtonElement>
    ) {
        if (!gesture.move(
            event.clientX,
            event.clientY
        )) {
            setHolding(false);
        }
    }

    function pointerEnd() {
        gesture.up();
        setHolding(false);
    }

    function pointerCancel() {
        gesture.cancel();
        setHolding(false);
    }

    function click(
        event: MouseEvent<HTMLButtonElement>
    ) {
        if (gesture.consumeClick()) {
            event.preventDefault();
            return;
        }

        event.currentTarget.form?.requestSubmit();
    }

    return (
        <button
            type="button"
            className={
                'composer-main-action composer-send-hold' +
                (holding ? ' is-holding' : '')
            }
            aria-label={
                canSchedule
                    ? 'Отправить сообщение. Удерживайте для выбора времени'
                    : 'Отправить сообщение'
            }
            title={
                canSchedule
                    ? 'Нажмите — отправить, удерживайте — отправить позже'
                    : 'Отправить сообщение'
            }
            disabled={disabled}
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerEnd}
            onPointerCancel={pointerCancel}
            onPointerLeave={pointerCancel}
            onContextMenu={event => event.preventDefault()}
            onMouseDown={event => event.preventDefault()}
            onKeyDown={event => {
                if (
                    event.key === 'Enter' ||
                    event.key === ' '
                ) {
                    gesture.reset();
                }
            }}
            onClick={click}
        >
            <svg
                className="composer-action-icon"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
        </button>
    );
}
