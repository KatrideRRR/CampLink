import type { QueuedMedia } from './media-outbox';

type ConfirmedMessage = {
    id: number;
    senderId: number;
    recipientId: number;
    clientMessageId: string;
    media?: {
        kind: 'image' | 'voice';
    };
};

type MediaRequest = (
    path: string,
    options: RequestInit
) => Promise<Response>;

type AcknowledgeMedia = (
    userId: number,
    clientMessageId: string
) => Promise<void>;

export async function uploadQueuedMedia<
    T extends ConfirmedMessage
>(
    item: QueuedMedia,
    request: MediaRequest,
    acknowledge: AcknowledgeMedia
): Promise<T> {
    const params = new URLSearchParams({
        toUserId: String(item.peerId),
        clientMessageId: item.clientMessageId,
        kind: item.kind,
    });

    if (item.replyToMessageId !== null) {
        params.set(
            'replyToMessageId',
            String(item.replyToMessageId)
        );
    }

    const response = await request(
        `/api/media/send?${params.toString()}`,
        {
            method: 'POST',
            headers: {
                'Content-Type': item.blob.type,
            },
            body: item.blob,
        }
    );

    if (!response.ok) {
        throw new Error('Media upload failed');
    }

    const result = await response.json() as {
        ok?: boolean;
        message?: T;
    };

    const message = result.message;

    if (
        result.ok !== true ||
        !message ||
        !Number.isSafeInteger(message.id) ||
        message.senderId !== item.userId ||
        message.recipientId !== item.peerId ||
        message.clientMessageId !== item.clientMessageId ||
        message.media?.kind !== item.kind
    ) {
        throw new Error('Invalid media acknowledgement');
    }

    // Only the confirmed item can leave durable storage.
    await acknowledge(
        item.userId,
        item.clientMessageId
    );

    return message;
}
