export type QueuedMedia = {
    userId: number;
    peerId: number;
    clientMessageId: string;
    kind: 'image' | 'voice';
    blob: Blob;
    replyToMessageId: number | null;
    createdAt: string;
};

const DATABASE = 'camplink-media-outbox-v1';
const STORE = 'media';
const MAX_BYTES = 8 * 1024 * 1024;

function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB unavailable'));
            return;
        }

        const request = indexedDB.open(DATABASE, 1);

        request.onupgradeneeded = () => {
            const db = request.result;

            if (!db.objectStoreNames.contains(STORE)) {
                const store = db.createObjectStore(STORE, {
                    keyPath: ['userId', 'clientMessageId'],
                });

                store.createIndex('userId', 'userId');
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () =>
            reject(new Error('Media database blocked'));
    });
}

async function transaction<T>(
    mode: IDBTransactionMode,
    operation: (
        store: IDBObjectStore,
        setResult: (value: T) => void
    ) => void
): Promise<T> {
    const db = await openDatabase();

    return new Promise<T>((resolve, reject) => {
        let value: T | undefined;
        const tx = db.transaction(STORE, mode);

        tx.oncomplete = () => {
            db.close();
            resolve(value as T);
        };

        const fail = () => {
            db.close();
            reject(tx.error ?? new Error('Media storage failed'));
        };

        tx.onerror = fail;
        tx.onabort = fail;

        try {
            operation(tx.objectStore(STORE), result => {
                value = result;
            });
        } catch (error) {
            reject(error);
            tx.abort();
        }
    });
}

export async function enqueueMedia(
    item: QueuedMedia
): Promise<void> {
    if (
        !Number.isSafeInteger(item.userId) ||
        item.userId <= 0 ||
        !Number.isSafeInteger(item.peerId) ||
        item.peerId <= 0 ||
        item.peerId === item.userId ||
        !/^[a-f0-9-]{36}$/i.test(item.clientMessageId) ||
        !['image', 'voice'].includes(item.kind) ||
        !(item.blob instanceof Blob) ||
        item.blob.size === 0 ||
        item.blob.size > MAX_BYTES ||
        !Number.isFinite(Date.parse(item.createdAt)) ||
        (
            item.replyToMessageId !== null &&
            (
                !Number.isSafeInteger(item.replyToMessageId) ||
                item.replyToMessageId <= 0
            )
        )
    ) {
        throw new Error('Invalid offline media');
    }

    await transaction<void>('readwrite', store => {
        store.put(item);
    });
}

export async function listQueuedMedia(
    userId: number
): Promise<QueuedMedia[]> {
    return transaction<QueuedMedia[]>(
        'readonly',
        (store, setResult) => {
            const request = store
                .index('userId')
                .getAll(IDBKeyRange.only(userId));

            request.onsuccess = () => {
                setResult(request.result.sort(
                    (a, b) =>
                        a.createdAt.localeCompare(b.createdAt)
                ));
            };
        }
    );
}

export async function removeQueuedMedia(
    userId: number,
    clientMessageId: string
): Promise<void> {
    await transaction<void>('readwrite', store => {
        store.delete([userId, clientMessageId]);
    });
}
