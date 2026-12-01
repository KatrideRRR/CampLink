import { useEffect } from 'react';
import './DeleteActionSheet.css';

export type DeleteChoice = 'me' | 'all' | 'chat';

type Props = {
    kind: 'message' | 'chat';
    allowDeleteForAll: boolean;
    busy: boolean;
    error: string;
    onChoose: (choice: DeleteChoice) => void;
    onClose: () => void;
};

export function DeleteActionSheet({
    kind,
    allowDeleteForAll,
    busy,
    error,
    onChoose,
    onClose,
}: Props) {
    useEffect(() => {
        if (busy) return;

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        document.addEventListener('keydown', onKey);

        return () =>
            document.removeEventListener('keydown', onKey);
    }, [busy, onClose]);

    const chat = kind === 'chat';

    return (
        <div
            className="delete-sheet-overlay"
            onClick={event => {
                if (event.target === event.currentTarget &&
                    !busy) {
                    onClose();
                }
            }}
        >
            <section
                className="delete-sheet"
                role="dialog"
                aria-modal="true"
                aria-label={
                    chat ? 'Удалить чат' : 'Удалить сообщение'
                }
            >
                <div className="delete-sheet-handle" />

                <h2>
                    {chat ? 'Удалить переписку?' :
                        'Удалить сообщение?'}
                </h2>

                <p>
                    {chat
                        ? 'Переписка исчезнет только у вас. ' +
                          'У собеседника история сохранится.'
                        : 'Выберите, у кого удалить сообщение.'}
                </p>

                {chat ? (
                    <button
                        type="button"
                        className="delete-sheet-danger"
                        disabled={busy}
                        onClick={() => onChoose('chat')}
                    >
                        {busy ? 'Удаляем…' : 'Удалить чат'}
                    </button>
                ) : (
                    <>
                        <button
                            type="button"
                            className="delete-sheet-option"
                            disabled={busy}
                            onClick={() => onChoose('me')}
                        >
                            Удалить у себя
                            <small>
                                У собеседника сообщение останется
                            </small>
                        </button>

                        {allowDeleteForAll && (
                            <button
                                type="button"
                                className="delete-sheet-danger"
                                disabled={busy}
                                onClick={() => onChoose('all')}
                            >
                                Удалить у всех
                                <small>
                                    Вместо сообщения останется
                                    отметка об удалении
                                </small>
                            </button>
                        )}
                    </>
                )}

                {error && (
                    <p className="delete-sheet-error" role="alert">
                        {error}
                    </p>
                )}

                <button
                    type="button"
                    className="delete-sheet-cancel"
                    disabled={busy}
                    onClick={onClose}
                >
                    Отмена
                </button>
            </section>
        </div>
    );
}
