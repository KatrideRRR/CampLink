import type { MessageMedia } from './media-types';

export type OfflineUser = {
    id: number;
    username: string;
    displayName?: string;
};

export type OfflineMessage = {
    media?: MessageMedia;
    deletedForAllAt?: string | null;

    id: number;
    senderId: number;
    recipientId: number;
    clientMessageId: string;
    text: string;
    createdAt: string;
    readAt?: string | null;
    replyToMessageId?: number | null;
    replyToText?: string | null;
    replyToSenderId?: number | null;
    reactions?: {
        userId: number;
        emoji: string;
    }[];
};

type StorageLike = Pick<
    Storage,
    'getItem' | 'setItem' | 'removeItem'
>;

export type ChatVisibility = {
    hiddenThroughMessageId: number;
    hiddenMessageIds: number[];
};

type OfflineData = {
    contacts: OfflineUser[];
    threads: Record<string, unknown>;
    recalls: Record<string, Record<string, string>>;
    visibility: Record<string, ChatVisibility>;
};

const PROFILE_KEY = 'camplink.offline.profile.v1';
const DATA_PREFIX = 'camplink.offline.data.v1.';
const MAX_CONTACTS = 50;
const MAX_MESSAGES = 50;
const OFFLINE_DAYS = 7;

function getStorage(storage?: StorageLike) {
    return storage ?? window.localStorage;
}

function isUser(value: unknown): value is OfflineUser {
    if (!value || typeof value !== 'object') {
        return false;
    }

    const user = value as Partial<OfflineUser>;

    return (
        Number.isSafeInteger(user.id) &&
        Number(user.id) > 0 &&
        typeof user.username === 'string' &&
        user.username.length > 0 &&
        user.username.length <= 24
    );
}

function isMessage(
    value: unknown
): value is OfflineMessage {
    if (!value || typeof value !== 'object') {
        return false;
    }

    const message = value as Partial<OfflineMessage>;

    return (
        Number.isSafeInteger(message.id) &&
        Number(message.id) > 0 &&
        Number.isSafeInteger(message.senderId) &&
        Number.isSafeInteger(message.recipientId) &&
        typeof message.clientMessageId === 'string' &&
        typeof message.text === 'string' &&
        typeof message.createdAt === 'string'
    );
}

function emptyData(): OfflineData {
    return {
        contacts: [],
        threads: {},
        recalls: {},
        visibility: {},
    };
}

function readData(
    userId: number,
    storage?: StorageLike
): OfflineData {
    try {
        const raw = getStorage(storage).getItem(
            DATA_PREFIX + userId
        );

        if (!raw) return emptyData();

        const parsed: unknown = JSON.parse(raw);

        if (!parsed || typeof parsed !== 'object') {
            return emptyData();
        }

        const data = parsed as Partial<OfflineData>;

        return {
            contacts: Array.isArray(data.contacts)
                ? data.contacts
                    .filter(isUser)
                    .slice(0, MAX_CONTACTS)
                : [],
            threads:
                data.threads &&
                typeof data.threads === 'object' &&
                !Array.isArray(data.threads)
                    ? data.threads
                    : {},
            recalls:
                data.recalls &&
                typeof data.recalls === 'object' &&
                !Array.isArray(data.recalls)
                    ? data.recalls
                    : {},
            visibility:
                data.visibility &&
                typeof data.visibility === 'object' &&
                !Array.isArray(data.visibility)
                    ? data.visibility
                    : {},
        };
    } catch {
        return emptyData();
    }
}

function writeData(
    userId: number,
    data: OfflineData,
    storage?: StorageLike
): void {
    try {
        getStorage(storage).setItem(
            DATA_PREFIX + userId,
            JSON.stringify(data)
        );
    } catch {
        // Online messaging must continue even if cache is full.
    }
}

export function saveOfflineUser(
    user: OfflineUser,
    storage?: StorageLike,
    now = Date.now()
): void {
    if (!isUser(user)) return;

    try {
        getStorage(storage).setItem(
            PROFILE_KEY,
            JSON.stringify({ user, verifiedAt: now })
        );
    } catch {
        // Offline access will remain unavailable.
    }
}

export function readOfflineUser(
    storage?: StorageLike,
    now = Date.now()
): OfflineUser | null {
    try {
        const raw = getStorage(storage).getItem(PROFILE_KEY);

        if (!raw) return null;

        const saved: unknown = JSON.parse(raw);

        if (!saved || typeof saved !== 'object') {
            return null;
        }

        const profile = saved as {
            user?: unknown;
            verifiedAt?: unknown;
        };

        if (
            !isUser(profile.user) ||
            typeof profile.verifiedAt !== 'number'
        ) {
            return null;
        }

        const age = now - profile.verifiedAt;
        const maxAge = OFFLINE_DAYS * 24 * 60 * 60 * 1000;

        if (age < 0 || age >= maxAge) {
            return null;
        }

        return profile.user;
    } catch {
        return null;
    }
}

export function decideSession(
    status: number | 'unreachable',
    cached: OfflineUser | null,
    serverUser: OfflineUser | null = null
) {
    if (status === 401) {
        return {
            user: null,
            offline: false,
            invalidate: true,
        };
    }

    if (status === 200 && isUser(serverUser)) {
        return {
            user: serverUser,
            offline: false,
            invalidate: false,
        };
    }

    return {
        user: cached,
        offline: cached !== null,
        invalidate: false,
    };
}

export function readOfflineContacts(
    userId: number,
    storage?: StorageLike
): OfflineUser[] {
    return readData(userId, storage).contacts;
}

export function saveOfflineContacts(
    userId: number,
    contacts: OfflineUser[],
    storage?: StorageLike
): void {
    const data = readData(userId, storage);

    data.contacts = contacts
        .filter(isUser)
        .filter((user) => user.id !== userId)
        .slice(0, MAX_CONTACTS);

    writeData(userId, data, storage);
}

function compareMessageTime(
    a: OfflineMessage,
    b: OfflineMessage
): number {
    const first = Date.parse(a.createdAt);
    const second = Date.parse(b.createdAt);

    if (
        Number.isFinite(first) &&
        Number.isFinite(second) &&
        first !== second
    ) {
        return first - second;
    }

    return a.id - b.id;
}

function recallMap(
    data: OfflineData,
    peerId: number
): Record<string, string> {
    const raw = data.recalls[String(peerId)];

    if (!raw || typeof raw !== 'object') return {};

    return Object.fromEntries(
        Object.entries(raw)
            .filter(([id, at]) =>
                Number.isSafeInteger(Number(id)) &&
                Number(id) > 0 &&
                typeof at === 'string' &&
                Number.isFinite(Date.parse(at))
            )
            .slice(-1000)
    );
}

function belongsToOfflineChat(
    message: OfflineMessage,
    userId: number,
    peerId: number
): boolean {
    return (
        (message.senderId === userId &&
            message.recipientId === peerId) ||
        (message.senderId === peerId &&
            message.recipientId === userId)
    );
}

function cleanRecalledMessage(
    message: OfflineMessage,
    recalled: Record<string, string>
): OfflineMessage {
    const deletedAt =
        recalled[String(message.id)] ??
        message.deletedForAllAt;

    let cleaned = message;

    if (deletedAt) {
        cleaned = {
            ...message,
            text: 'Сообщение удалено',
            deletedForAllAt: deletedAt,
            media: undefined,
            reactions: [],
        };
    }

    if (
        cleaned.replyToMessageId &&
        recalled[String(cleaned.replyToMessageId)]
    ) {
        cleaned = {
            ...cleaned,
            replyToText: 'Сообщение удалено',
        };
    }

    return cleaned;
}

function rememberRecalls(
    previous: Record<string, string>,
    incoming: OfflineMessage[]
): Record<string, string> {
    const result = { ...previous };

    for (const message of incoming) {
        if (
            isMessage(message) &&
            typeof message.deletedForAllAt === 'string' &&
            Number.isFinite(
                Date.parse(message.deletedForAllAt)
            )
        ) {
            result[String(message.id)] =
                message.deletedForAllAt;
        }
    }

    return Object.fromEntries(
        Object.entries(result).slice(-1000)
    );
}


function normalizeVisibility(raw: unknown): ChatVisibility {
    const value = raw && typeof raw === 'object'
        ? raw as Partial<ChatVisibility>
        : {};

    return {
        hiddenThroughMessageId:
            Number.isSafeInteger(value.hiddenThroughMessageId) &&
            Number(value.hiddenThroughMessageId) >= 0
                ? Number(value.hiddenThroughMessageId)
                : 0,
        hiddenMessageIds: Array.isArray(value.hiddenMessageIds)
            ? [...new Set(
                value.hiddenMessageIds.filter(
                    (id): id is number =>
                        Number.isSafeInteger(id) && id > 0
                )
            )]
            : [],
    };
}

function localVisibility(
    data: OfflineData,
    peerId: number
): ChatVisibility {
    return normalizeVisibility(
        data.visibility[String(peerId)]
    );
}

function mergeVisibility(
    current: ChatVisibility,
    next?: ChatVisibility
): ChatVisibility {
    const incoming = normalizeVisibility(next);

    return {
        hiddenThroughMessageId: Math.max(
            current.hiddenThroughMessageId,
            incoming.hiddenThroughMessageId
        ),
        hiddenMessageIds: [...new Set([
            ...current.hiddenMessageIds,
            ...incoming.hiddenMessageIds,
        ])],
    };
}

function isVisible(
    message: OfflineMessage,
    visibility: ChatVisibility
): boolean {
    return (
        message.id > visibility.hiddenThroughMessageId &&
        !visibility.hiddenMessageIds.includes(message.id)
    );
}

export function hideOfflineMessageForUser(
    userId: number,
    peerId: number,
    messageId: number,
    storage?: StorageLike
): OfflineMessage[] {
    if (
        !Number.isSafeInteger(messageId) ||
        messageId <= 0 ||
        !Number.isSafeInteger(peerId) ||
        peerId <= 0
    ) {
        return readOfflineMessages(userId, peerId, storage);
    }

    const data = readData(userId, storage);
    const current = localVisibility(data, peerId);

    const visibility = mergeVisibility(current, {
        hiddenThroughMessageId: 0,
        hiddenMessageIds: [messageId],
    });

    data.visibility[String(peerId)] = visibility;

    const thread = data.threads[String(peerId)];

    if (Array.isArray(thread)) {
        data.threads[String(peerId)] = thread
            .filter(isMessage)
            .filter(item => isVisible(item, visibility));
    }

    writeData(userId, data, storage);

    return readOfflineMessages(userId, peerId, storage);
}

export function hideOfflineChatForUser(
    userId: number,
    peerId: number,
    hiddenThroughMessageId: number,
    storage?: StorageLike
): OfflineMessage[] {
    if (
        !Number.isSafeInteger(peerId) ||
        peerId <= 0 ||
        !Number.isSafeInteger(hiddenThroughMessageId) ||
        hiddenThroughMessageId < 0
    ) {
        return readOfflineMessages(userId, peerId, storage);
    }

    const data = readData(userId, storage);

    const visibility = mergeVisibility(
        localVisibility(data, peerId),
        {
            hiddenThroughMessageId,
            hiddenMessageIds: [],
        }
    );

    data.visibility[String(peerId)] = visibility;

    const thread = data.threads[String(peerId)];

    if (Array.isArray(thread)) {
        data.threads[String(peerId)] = thread
            .filter(isMessage)
            .filter(item => isVisible(item, visibility));
    }

    writeData(userId, data, storage);

    return readOfflineMessages(userId, peerId, storage);
}

export function readOfflineMessages(
    userId: number,
    peerId: number,
    storage?: StorageLike
): OfflineMessage[] {
    const data = readData(userId, storage);
    const thread = data.threads[String(peerId)];

    if (!Array.isArray(thread)) return [];

    const recalled = recallMap(data, peerId);
    const visibility = localVisibility(data, peerId);

    return thread
        .filter(isMessage)
        .filter(message =>
            belongsToOfflineChat(message, userId, peerId)
        )
        .filter(message => isVisible(message, visibility))
        .map(message =>
            cleanRecalledMessage(message, recalled)
        )
        .sort(compareMessageTime)
        .slice(-MAX_MESSAGES);
}

export function saveOfflineMessages(
    userId: number,
    peerId: number,
    incoming: OfflineMessage[],
    storage?: StorageLike
): OfflineMessage[] {
    const data = readData(userId, storage);
    const recalled = rememberRecalls(
        recallMap(data, peerId),
        incoming
    );

    data.recalls[String(peerId)] = recalled;
    const visibility = localVisibility(data, peerId);

    const combined = new Map<number, OfflineMessage>();

    for (const message of [
        ...readOfflineMessages(userId, peerId, storage),
        ...incoming,
    ]) {
        if (
            !isMessage(message) ||
            !belongsToOfflineChat(message, userId, peerId) ||
            !isVisible(message, visibility)
        ) {
            continue;
        }

        combined.set(
            message.id,
            cleanRecalledMessage(message, recalled)
        );
    }

    const updated = [...combined.values()]
        .map(message =>
            cleanRecalledMessage(message, recalled)
        )
        .sort(compareMessageTime)
        .slice(-MAX_MESSAGES);

    data.threads[String(peerId)] = updated;
    writeData(userId, data, storage);

    return updated;
}

/**
 * Server history is authoritative.
 * Do not merge old cached messages back into it.
 */
export function replaceOfflineMessages(
    userId: number,
    peerId: number,
    history: OfflineMessage[],
    storage?: StorageLike,
    serverVisibility?: ChatVisibility
): OfflineMessage[] {
    const data = readData(userId, storage);
    const recalled = rememberRecalls(
        recallMap(data, peerId),
        history
    );

    data.recalls[String(peerId)] = recalled;

    const visibility = mergeVisibility(
        localVisibility(data, peerId),
        serverVisibility
    );

    data.visibility[String(peerId)] = visibility;

    const confirmed = history
        .filter(isMessage)
        .filter(message =>
            belongsToOfflineChat(message, userId, peerId)
        )
        .filter(message => isVisible(message, visibility))
        .map(message =>
            cleanRecalledMessage(message, recalled)
        )
        .sort(compareMessageTime);

    // Keep at most 50 locally, but display all
    // messages returned by the server.
    data.threads[String(peerId)] =
        confirmed.slice(-MAX_MESSAGES);

    writeData(userId, data, storage);

    return confirmed;
}

/**
 * A recalled message remains a tombstone.
 * A late socket event or retry must not restore its text.
 */
export function recallOfflineMessage(
    userId: number,
    peerId: number,
    messageId: number,
    deletedForAllAt: string,
    storage?: StorageLike
): OfflineMessage[] {
    if (
        !Number.isSafeInteger(messageId) ||
        messageId <= 0 ||
        !Number.isFinite(Date.parse(deletedForAllAt))
    ) {
        return readOfflineMessages(
            userId, peerId, storage
        );
    }

    const data = readData(userId, storage);
    const recalled = recallMap(data, peerId);

    recalled[String(messageId)] = deletedForAllAt;
    data.recalls[String(peerId)] = recalled;

    const thread = data.threads[String(peerId)];

    if (Array.isArray(thread)) {
        data.threads[String(peerId)] = thread
            .filter(isMessage)
            .map(message =>
                cleanRecalledMessage(message, recalled)
            );
    }

    writeData(userId, data, storage);

    return readOfflineMessages(userId, peerId, storage);
}

export function clearOfflineCache(
    userId: number,
    storage?: StorageLike
): void {
    const source = getStorage(storage);
    const profile = readOfflineUser(source);

    try {
        source.removeItem(DATA_PREFIX + userId);

        if (profile?.id === userId) {
            source.removeItem(PROFILE_KEY);
        }
    } catch {
        // Storage may be unavailable.
    }
}
