import {
    useEffect,
    useRef,
    useState,
    type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../services/native-auth';
import {
    neighboringPhotos,
    resolveGallerySwipe,
} from '../services/photo-gallery';
import './PhotoGallery.css';

type Props = {
    imageIds: string[];
    initialId: string;
    initialUrl: string;
    onClose: () => void;
};

export function PhotoGallery({
    imageIds,
    initialId,
    initialUrl,
    onClose,
}: Props) {
    const [currentId, setCurrentId] = useState(initialId);
    const [sources, setSources] = useState<Record<string, string>>(
        () => ({ [initialId]: initialUrl })
    );
    const [failedId, setFailedId] = useState<string | null>(null);
    const [retry, setRetry] = useState(0);

    const closeRef = useRef<HTMLButtonElement>(null);
    const touchRef = useRef<{ x: number; y: number } | null>(null);
    const ownedUrls = useRef(new Set<string>());

    const index = imageIds.indexOf(currentId);
    const previousId = index > 0 ? imageIds[index - 1] : null;
    const nextId =
        index >= 0 && index < imageIds.length - 1
            ? imageIds[index + 1]
            : null;

    const currentSource =
        sources[currentId] ??
        (currentId === initialId ? initialUrl : null);

    function move(direction: 'previous' | 'next') {
        const target =
            direction === 'next' ? nextId : previousId;

        if (target) {
            setFailedId(null);
            setCurrentId(target);
        }
    }

    useEffect(() => {
        closeRef.current?.focus();

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = previousOverflow;
            for (const url of ownedUrls.current) {
                URL.revokeObjectURL(url);
            }
            ownedUrls.current.clear();
        };
    }, []);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                move('previous');
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                move('next');
            }
        };

        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    });

    useEffect(() => {
        const controller = new AbortController();
        const ids = neighboringPhotos(imageIds, currentId);

        for (const id of ids) {
            if (id === initialId || sources[id]) continue;

            void (async () => {
                try {
                    const response = await apiFetch(
                        `/api/media/${encodeURIComponent(id)}`,
                        { signal: controller.signal }
                    );

                    if (!response.ok) {
                        throw new Error('Photo unavailable');
                    }

                    const blob = await response.blob();

                    if (controller.signal.aborted) return;

                    const url = URL.createObjectURL(blob);
                    ownedUrls.current.add(url);

                    setSources(previous => {
                        if (previous[id]) {
                            URL.revokeObjectURL(url);
                            ownedUrls.current.delete(url);
                            return previous;
                        }

                        return { ...previous, [id]: url };
                    });
                } catch {
                    if (
                        !controller.signal.aborted &&
                        id === currentId
                    ) {
                        setFailedId(id);
                    }
                }
            })();
        }

        return () => controller.abort();
    }, [currentId, previousId, nextId, retry]);

    function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
        if (event.touches.length !== 1) {
            touchRef.current = null;
            return;
        }

        touchRef.current = {
            x: event.touches[0].clientX,
            y: event.touches[0].clientY,
        };
    }

    function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
        const start = touchRef.current;
        touchRef.current = null;

        if (!start || event.changedTouches.length !== 1) return;

        const touch = event.changedTouches[0];

        const direction = resolveGallerySwipe(
            start.x,
            start.y,
            touch.clientX,
            touch.clientY
        );

        if (direction) move(direction);
    }

    return createPortal(
        <div
            className="photo-gallery-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Просмотр фотографий"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={() => {
                touchRef.current = null;
            }}
            onClick={event => {
                if (event.target === event.currentTarget) {
                    onClose();
                }
            }}
        >
            <header className="photo-gallery-header">
                <span>
                    {index >= 0 ? index + 1 : 1}
                    {' / '}
                    {imageIds.length || 1}
                </span>

                <button
                    ref={closeRef}
                    type="button"
                    className="photo-gallery-close"
                    aria-label="Закрыть просмотр"
                    onClick={onClose}
                >
                    ×
                </button>
            </header>

            <div className="photo-gallery-stage">
                {previousId && (
                    <button
                        type="button"
                        className="photo-gallery-prev"
                        aria-label="Предыдущая фотография"
                        onClick={() => move('previous')}
                    >
                        ‹
                    </button>
                )}

                {currentSource ? (
                    <img
                        key={currentId}
                        src={currentSource}
                        alt="Фотография из переписки"
                        draggable={false}
                    />
                ) : (
                    <div className="photo-gallery-status">
                        {failedId === currentId ? (
                            <>
                                <span>Не удалось загрузить фото</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFailedId(null);
                                        setRetry(value => value + 1);
                                    }}
                                >
                                    Повторить
                                </button>
                            </>
                        ) : (
                            'Загружаем фотографию…'
                        )}
                    </div>
                )}

                {nextId && (
                    <button
                        type="button"
                        className="photo-gallery-next"
                        aria-label="Следующая фотография"
                        onClick={() => move('next')}
                    >
                        ›
                    </button>
                )}
            </div>

            <div className="photo-gallery-footer">
                Листайте фотографии свайпом
            </div>
        </div>,
        document.body
    );
}
