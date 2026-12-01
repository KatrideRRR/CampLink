import type { MessageMedia } from './services/media-types';
import {
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
    type FormEvent,
    type TouchEvent as ReactTouchEvent,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Socket } from 'socket.io-client';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { connectToServer } from './services/connection';
import {
    apiFetch,
    isBundledNative,
    restoreNativeSession,
    saveNativeSession,
    clearNativeSession,
} from './services/native-auth';
import {
    enqueueOutboxMessage,
    readOutbox,
    removeOutboxMessage,
    type QueuedMessage,
} from './services/outbox';
import { uploadQueuedMedia } from './services/media-delivery';
import {
    enqueueMedia,
    listQueuedMedia,
    removeQueuedMedia,
    type QueuedMedia,
} from './services/media-outbox';
import { observeIosLifecycle } from './services/ios-native';
import {
    clearOfflineCache,
    decideSession,
    readOfflineMessages,
    readOfflineUser,
    recallOfflineMessage,
    replaceOfflineMessages,
    hideOfflineMessageForUser,
    hideOfflineChatForUser,
    type ChatVisibility,
    saveOfflineContacts,
    saveOfflineMessages,
    saveOfflineUser,
} from './services/offline';
import {
    isNativeIos,
    observePushRegistration,
    observePushNavigation,
    restoreIosPushRegistration,
    registerIosPush,
    type PushStatus,
} from './services/push-ios';
import {
    backupIosSnapshot,
    restoreIosSnapshot,
    clearIosSnapshot,
} from './services/native-cache';
import {
    clearRelayCredential,
    createRelayTransport,
    saveRelayCredential,
    type RelayCredential,
} from './services/relay';
import { deliverMessage } from './services/delivery';
import {
    applyReadReceipt,
    type ReadReceipt,
} from './services/read-receipts';
import {
    selectNextPendingMessage,
} from './services/outbox-selection';
import type { MessageTransport } from './services/transports';
import { buildChatTimeline } from './services/timeline';
import {
    loadThemePreference,
    nextThemePreference,
    resolveTheme,
    saveThemePreference,
    type ThemePreference,
} from './services/theme';
import {
    ACKNOWLEDGED_REACTION,
    REACTION_CHOICES,
    applyReactionUpdate,
    isRightSwipe,
    isBackSwipe,
    type ReactionUpdate,
} from './services/message-interactions';
import {
    normalizeUnreadCounts,
    updateUnreadCount,
    loadUnreadCounts,
    saveUnreadCounts,
    clearUnreadCounts,
} from './services/unread-chats';
import { MediaBubble } from './components/MediaBubble';
import {
    LoginForm,
    type LoginCredentials,
} from './components/LoginForm';
import { VoiceRecordingBar } from './components/VoiceRecordingBar';
import { PasswordResetForm } from './components/PasswordResetForm';
import { HoldToSendButton } from './components/HoldToSendButton';
import {
    classifyVoiceGesture,
    previewVoiceGesture,
    type VoiceGestureAction,
    type VoiceGestureHint,
} from './services/voice-gesture';
import {
    readChatList,
    saveChatList,
    sortChatList,
    type ChatPeer,
} from './services/chat-list';
import {
    NewChatDialog,
    type FoundUser,
} from './components/NewChatDialog';
import {
    RegistrationForm,
    type RegistrationPayload,
} from './components/RegistrationForm';
import {
    unlockNotificationSound,
    playNotificationSound,
} from './services/notification-sound';
import {
    decideIncomingNotice,
} from './services/notification-policy';
import {
    SettingsPage,
    type PushDiagnostics,
    type PushTestResult,
} from './components/SettingsPage';
import { PasskeySetupPrompt } from './components/PasskeySetupPrompt';
import { ScheduledSendDialog } from './components/ScheduledSendDialog';
import {
    DeleteActionSheet,
    type DeleteChoice,
} from './components/DeleteActionSheet';
import {
    listScheduledMessages,
    createScheduledMessage,
    cancelScheduledMessage,
    type ScheduledMessage,
} from './services/scheduled-messages';
import {
    listCampLinkPasskeys,
    passkeysAvailable,
} from './services/passkeys';
import {
    createCampLinkPasskey,
    loginWithCampLinkPasskey,
} from './services/passkeys';
import './App.css';
import './chat-composer-polish.css';

import './chat-header-islands.css';

type User = {
    id: number;
    username: string;
    displayName?: string;
};

type ChatMessage = {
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

type DeletionTarget =
    | {
        kind: 'message';
        peerId: number;
        messageId: number;
        isAuthor: boolean;
        recalled: boolean;
    }
    | {
        kind: 'chat';
        peerId: number;
    };

type SendResponse = {
    ok: boolean;
    message?: ChatMessage;
    error?: string;
};

async function apiGet<T>(url: string): Promise<T> {
    const response = await apiFetch(url);

    if (!response.ok) {
        throw new Error('Request failed');
    }

    return response.json() as Promise<T>;
}

async function apiPost<T>(
    url: string,
    body: Record<string, unknown>
): Promise<T> {
    const response = await apiFetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error('Request failed');
    }

    return response.json() as Promise<T>;
}

function mergeMessages(
    previous: ChatMessage[],
    incoming: ChatMessage[]
): ChatMessage[] {
    const messages = new Map<number, ChatMessage>();

    for (const message of [...previous, ...incoming]) {
        messages.set(message.id, message);
    }

    return [...messages.values()].sort((a, b) => a.id - b.id);
}

function belongsToChat(
    message: ChatMessage,
    ownId: number,
    peerId: number
) {
    return (
        (message.senderId === ownId &&
            message.recipientId === peerId) ||
        (message.senderId === peerId &&
            message.recipientId === ownId)
    );
}

function snapshotChatNow(userId: number): void {
    void backupIosSnapshot(userId).catch(error => {
        console.warn(
            '[CampLink] Immediate cache backup failed',
            error
        );
    });
}

function App() {

    const [themePreference, setThemePreference] =
        useState<ThemePreference>(loadThemePreference);

    useEffect(() => {
        const media = window.matchMedia(
            '(prefers-color-scheme: dark)'
        );

        const applyTheme = () => {
            document.documentElement.dataset.theme =
                resolveTheme(themePreference, media.matches);
        };

        applyTheme();

        media.addEventListener('change', applyTheme);

        return () => {
            media.removeEventListener('change', applyTheme);
        };
    }, [themePreference]);

    const [pushStatus, setPushStatus] =
        useState<PushStatus>('off');

    useEffect(() => {
        return observePushRegistration(setPushStatus);
    }, []);

    async function enableIosPush() {
        setPushStatus('requesting');

        try {
            const result = await registerIosPush();
            setPushStatus(result);
        } catch (error) {
            console.error('APNs setup failed', error);
            setPushStatus('error');
        }
    }

    function cycleTheme() {
        const next = nextThemePreference(themePreference);

        saveThemePreference(next);
        setThemePreference(next);
    }

    const themeLabel =
        themePreference === 'system'
            ? 'Системная'
            : themePreference === 'light'
                ? 'Светлая'
                : 'Тёмная';

    const [loading, setLoading] = useState(true);
    const [offlinePreview, setOfflinePreview] = useState(false);
    const [me, setMe] = useState<User | null>(null);

    useEffect(() => {
        if (!me || !Capacitor.isNativePlatform()) {
            return;
        }

        let confirmed = false;

        const save = () => {
            void backupIosSnapshot(me.id)
                .then((saved) => {
                    if (saved && !confirmed) {
                        confirmed = true;
                        console.info(
                            '[CampLink] Native chat cache saved'
                        );
                    }
                })
                .catch((error) => {
                    console.warn(
                        '[CampLink] Cache backup failed',
                        error
                    );
                });
        };

        save();

        const timer = window.setInterval(save, 3000);

        return () => {
            window.clearInterval(timer);
        };
    }, [me]);

    const [registerMode, setRegisterMode] =
        useState(false);
    const [passwordResetOpen, setPasswordResetOpen] =
        useState(false);

    const [peers, setPeers] = useState<ChatPeer[]>([]);

    const [contactSearchOpen, setContactSearchOpen] =
        useState(false);
    const [settingsOpen, setSettingsOpen] =
        useState(false);

    const [passkeyOfferUserId, setPasskeyOfferUserId] =
        useState<number | null>(null);

    const [passkeyOfferVisible, setPasskeyOfferVisible] =
        useState(false);

    useEffect(() => {
        if (!me || passkeyOfferUserId !== me.id) return;

        let active = true;

        const dismissedKey =
            `camplink.passkey-offer.dismissed.v1.${me.id}`;

        if (localStorage.getItem(dismissedKey) === '1') {
            return;
        }

        void Promise.all([
            passkeysAvailable(),
            listCampLinkPasskeys(),
        ]).then(([available, keys]) => {
            if (!active) return;

            const isMobile =
                Capacitor.isNativePlatform() ||
                window.matchMedia('(pointer: coarse)').matches;

            if (available && keys.length === 0 && isMobile) {
                setPasskeyOfferVisible(true);
            }
        }).catch(() => {
            // Never interrupt login because of Passkeys.
        });

        return () => {
            active = false;
        };
    }, [me?.id, passkeyOfferUserId]);

    const [unreadCounts, setUnreadCounts] =
        useState<Record<number, number>>({});

    useEffect(() => {
        setUnreadCounts(
            me ? loadUnreadCounts(me.id) : {}
        );
    }, [me?.id]);
    const [selectedPeerId, setSelectedPeerId] =
        useState<number | null>(null);
    const [mobileChatOpen, setMobileChatOpen] = useState(false);
    const [pendingPushPeerId, setPendingPushPeerId] =
        useState<number | null>(null);

    const pendingPushReadRef = useRef<{
        peerId: number;
        messageId: number;
    } | null>(null);

    useEffect(() => {
        return observePushNavigation(
            (peerId, messageId) => {
                pendingPushReadRef.current =
                    messageId !== null
                        ? { peerId, messageId }
                        : null;

                setPendingPushPeerId(peerId);
            }
        );
    }, []);

    const [mobileView, setMobileView] = useState(
        () => Capacitor.isNativePlatform() ||
            window.matchMedia('(max-width: 900px)').matches
    );

    useEffect(() => {
        const query = window.matchMedia('(max-width: 900px)');

        const update = () => {
            setMobileView(
                Capacitor.isNativePlatform() || query.matches
            );
        };

        query.addEventListener('change', update);

        return () => {
            query.removeEventListener('change', update);
        };
    }, []);

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [draft, setDraft] = useState('');

    const [scheduledDialogOpen, setScheduledDialogOpen] =
        useState(false);

    const [scheduledMessages, setScheduledMessages] =
        useState<ScheduledMessage[]>([]);

    const [cancelingScheduleId, setCancelingScheduleId] =
        useState<number | null>(null);

    const scheduledSubmissionRef = useRef<{
        clientMessageId: string;
        recipientId: number;
        text: string;
        scheduledAt: string;
    } | null>(null);

    useEffect(() => {
        if (!me || selectedPeerId === null) return;

        let active = true;

        void listScheduledMessages(selectedPeerId)
            .then(items => {
                if (active) {
                    setScheduledMessages(items);
                }
            })
            .catch(() => {
                // Chat is still available if scheduling is offline.
            });

        return () => {
            active = false;
        };
    }, [me?.id, selectedPeerId]);

    const galleryInputRef =
        useRef<HTMLInputElement | null>(null);

    const voiceRecorderRef =
        useRef<MediaRecorder | null>(null);

    const voiceStreamRef =
        useRef<MediaStream | null>(null);

    const voiceTimerRef =
        useRef<number | null>(null);

    const cancelRecordingRef = useRef(false);

    const voiceStartPendingRef = useRef(false);
    const voiceStartGenerationRef = useRef(0);

    const voiceDeferredActionRef =
        useRef<VoiceGestureAction | null>(null);

    const voiceGestureRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        startedAt: number;
    } | null>(null);

    const lastVoiceTouchAtRef = useRef(0);

    const [voiceLocked, setVoiceLocked] =
        useState(false);
    const [voiceGestureActive, setVoiceGestureActive] =
        useState(false);

    const [voiceGestureHint, setVoiceGestureHint] =
        useState<VoiceGestureHint>('holding');

    const [recordingVoice, setRecordingVoice] =
        useState(false);

    useEffect(() => {
        if (!recordingVoice) return;

        const onVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                stopVoiceRecording(true);
            }
        };

        document.addEventListener(
            'visibilitychange',
            onVisibilityChange
        );

        return () => {
            document.removeEventListener(
                'visibilitychange',
                onVisibilityChange
            );
        };
    }, [recordingVoice]);

    const [uploadingMedia, setUploadingMedia] =
        useState(false);

    const [queuedMedia, setQueuedMedia] =
        useState<QueuedMedia[]>([]);
    const pendingMedia = queuedMedia.find(
        item =>
            item.userId === me?.id &&
            item.peerId === selectedPeerId
    ) ?? null;
    const mediaSendingRef = useRef(false);
    const [replyTo, setReplyTo] =
        useState<ChatMessage | null>(null);
    const [reactionMenuMessageId, setReactionMenuMessageId] =
        useState<number | null>(null);

    const [deletionTarget, setDeletionTarget] =
        useState<DeletionTarget | null>(null);

    const [deletionBusy, setDeletionBusy] = useState(false);
    const [deletionError, setDeletionError] = useState('');
    const [connected, setConnected] = useState(false);
    const [showOfflineBanner, setShowOfflineBanner] =
        useState(false);
    const [pendingMessages, setPendingMessages] =
        useState<QueuedMessage[]>([]);
    const [error, setError] = useState('');
    const [rejectedMessageIds, setRejectedMessageIds] =
        useState<string[]>([]);

    const [onlineIds, setOnlineIds] =
        useState<number[]>([]);
    const [toast, setToast] = useState<{
        peerId: number;
        name: string;
        text: string;
    } | null>(null);

    const [newMessageAtBottom, setNewMessageAtBottom] =
        useState<{
            peerId: number;
            text: string;
        } | null>(null);

    useEffect(() => {
        if (!me) return;

        // Browsers require a user gesture before audio.
        const unlock = () => {
            void unlockNotificationSound();

            document.removeEventListener(
                'pointerdown', unlock
            );
            document.removeEventListener(
                'keydown', unlock
            );
        };

        document.addEventListener(
            'pointerdown', unlock
        );
        document.addEventListener(
            'keydown', unlock
        );

        return () => {
            document.removeEventListener(
                'pointerdown', unlock
            );
            document.removeEventListener(
                'keydown', unlock
            );
        };
    }, [me?.id]);

    const peersRef = useRef<User[]>([]);

    useEffect(() => {
        peersRef.current = peers;
    }, [peers]);

    useEffect(() => {
        if (!toast) return;

        const timer = window.setTimeout(
            () => setToast(null),
            4500
        );

        return () => window.clearTimeout(timer);
    }, [toast]);

    const socketRef = useRef<Socket | null>(null);
    const drainQueueRef = useRef<() => void>(() => {});
    const selectedPeerRef = useRef<number | null>(null);
    const messageListRef = useRef<HTMLDivElement | null>(null);
    const composerInputRef =
        useRef<HTMLTextAreaElement | null>(null);

    useLayoutEffect(() => {
        const field = composerInputRef.current;
        if (!field) return;

        // Reset before measuring so deletion also shrinks it.
        field.style.height = 'auto';
        field.style.height =
            `${Math.min(field.scrollHeight, 136)}px`;
    }, [
        draft,
        selectedPeerId,
        mobileChatOpen,
        mobileView,
    ]);
    const forceScrollAfterSendRef = useRef(false);
    const nearBottomRef = useRef(true);
    const composerRef = useRef<HTMLFormElement | null>(null);

    useLayoutEffect(() => {
        const composer = composerRef.current;
        const chat = composer?.closest('.chat') as
            HTMLElement | null;

        if (!composer || !chat) return;

        const updateSpacing = () => {
            const height = Math.ceil(
                composer.getBoundingClientRect().height + 8
            );

            chat.style.setProperty(
                '--camplink-composer-clearance',
                `${height}px`
            );

            if (nearBottomRef.current) {
                const list = messageListRef.current;

                if (list) {
                    list.scrollTop = list.scrollHeight;
                }
            }
        };

        updateSpacing();

        const observer = new ResizeObserver(updateSpacing);
        observer.observe(composer);

        return () => {
            observer.disconnect();
            chat.style.removeProperty(
                '--camplink-composer-clearance'
            );
        };
    }, [selectedPeerId, mobileChatOpen]);
    const previousScrollPeerRef = useRef<number | null>(null);
    const [showJumpToBottom, setShowJumpToBottom] =
        useState(false);

    const messageTouchRef = useRef<{
        message: ChatMessage;
        x: number;
        y: number;
        held: boolean;
    } | null>(null);

    const longPressTimerRef = useRef<number | null>(null);

    const lastTapRef = useRef<{
        id: number;
        at: number;
    } | null>(null);

    const edgeTouchRef = useRef<{
        x: number;
        y: number;
        dragging: boolean;
    } | null>(null);

    const lastReadSentRef = useRef<string | null>(null);
    const readPendingRef = useRef<string | null>(null);
    const keyboardFollowBottomRef = useRef(true);

    useEffect(() => {
        if (!me || pendingPushPeerId === null) return;

        if (pendingPushPeerId !== me.id) {
            // Push always opens the latest part of the chat.
            previousScrollPeerRef.current = null;
            selectedPeerRef.current = pendingPushPeerId;
            setSelectedPeerId(pendingPushPeerId);
            setMessages(
                readOfflineMessages(me.id, pendingPushPeerId)
            );
            setMobileChatOpen(true);
        }

        setPendingPushPeerId(null);
    }, [me, pendingPushPeerId]);

    useEffect(() => {
        if (!me || !isNativeIos) return;

        let active = true;
        let syncing = false;

        async function refreshPushRegistration() {
            if (!active || syncing) return;
            syncing = true;

            try {
                const registered =
                    await restoreIosPushRegistration();

                if (active) {
                    setPushStatus(
                        registered ? 'registered' : 'off'
                    );
                }
            } catch (error) {
                console.warn(
                    '[CampLink] Push sync failed',
                    error instanceof Error
                        ? error.message
                        : 'unknown'
                );

                if (active) {
                    setPushStatus('error');
                }
            } finally {
                syncing = false;
            }
        }

        void refreshPushRegistration();

        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                void refreshPushRegistration();
            }
        };

        document.addEventListener(
            'visibilitychange',
            onVisible
        );

        const nativeListener = NativeApp.addListener(
            'appStateChange',
            ({ isActive }) => {
                if (isActive) {
                    void refreshPushRegistration();
                }
            }
        );

        const retryTimer = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                void refreshPushRegistration();
            }
        }, 60000);

        return () => {
            active = false;
            window.clearInterval(retryTimer);
            document.removeEventListener(
                'visibilitychange',
                onVisible
            );

            void nativeListener
                .then(listener => listener.remove())
                .catch(() => {});
        };
    }, [me?.id]);

    useEffect(() => {
        if (!me || connected) {
            setShowOfflineBanner(false);
            return;
        }

        const timer = window.setTimeout(() => {
            setShowOfflineBanner(true);
        }, 3000);

        return () => window.clearTimeout(timer);
    }, [me, connected]);

    useEffect(() => {
        const reconnect = () => {
            const socket = socketRef.current;
            if (!socket) return;

            socket.disconnect();
            socket.connect();
        };

        const scrollToLatest = () => {
            if (!keyboardFollowBottomRef.current) return;

            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                    const list = messageListRef.current;

                    if (!list) return;

                    list.scrollTo({
                        top: list.scrollHeight,
                        behavior: 'auto',
                    });

                    nearBottomRef.current = true;
                });
            });
        };

        const stopObserving = observeIosLifecycle(
            reconnect,
            scrollToLatest,
            (available) => {
                const socket = socketRef.current;
                if (!socket) return;

                socket.disconnect();

                if (available) {
                    socket.connect();
                }
            },
            () => {
                keyboardFollowBottomRef.current =
                    nearBottomRef.current;
            }
        );

        return () => {
            stopObserving();
        };
    }, []);

    const selectedPeer =
        peers.find((peer) => peer.id === selectedPeerId) ??
        null;

    const timeline =
        me && selectedPeerId !== null
            ? buildChatTimeline(
                messages,
                pendingMessages,
                me.id,
                selectedPeerId
            )
            : [];

    const galleryPhotoIds = timeline.flatMap(item => {
        if (item.status !== 'confirmed') return [];

        const media = item.message.media;
        return media?.kind === 'image' ? [media.id] : [];
    });

    function markVisibleMessagesRead() {
        const socket = socketRef.current;

        if (
            !me ||
            !socket?.connected ||
            selectedPeerId === null ||
            document.visibilityState !== 'visible' ||
            (mobileView && !mobileChatOpen) ||
            !nearBottomRef.current
        ) {
            return;
        }

        const lastIncomingId = messages.reduce(
            (maximum, message) => {
                if (
                    message.senderId === selectedPeerId &&
                    message.recipientId === me.id
                ) {
                    return Math.max(maximum, message.id);
                }

                return maximum;
            },
            0
        );

        const pendingPush = pendingPushReadRef.current;

        const pushMessageId =
            pendingPush?.peerId === selectedPeerId
                ? pendingPush.messageId
                : 0;

        const readThroughId = Math.max(
            lastIncomingId,
            pushMessageId
        );

        if (readThroughId === 0) return;

        const key =
            `${me.id}:${selectedPeerId}:${readThroughId}`;

        if (
            lastReadSentRef.current === key ||
            readPendingRef.current === key
        ) {
            return;
        }

        readPendingRef.current = key;

        socket.timeout(5000).emit(
            'chat:read',
            {
                peerId: selectedPeerId,
                throughId: readThroughId,
            },
            (
                error: Error | null,
                response?: { ok?: boolean }
            ) => {
                if (readPendingRef.current === key) {
                    readPendingRef.current = null;
                }

                if (!error && response?.ok) {
                    lastReadSentRef.current = key;

                    const pending =
                        pendingPushReadRef.current;

                    if (
                        pending?.peerId === selectedPeerId &&
                        pending.messageId <= readThroughId
                    ) {
                        pendingPushReadRef.current = null;
                    }
                }
            }
        );
    }

    useEffect(() => {
        const update = () => markVisibleMessagesRead();

        update();

        document.addEventListener(
            'visibilitychange', update
        );
        window.addEventListener('focus', update);

        return () => {
            document.removeEventListener(
                'visibilitychange', update
            );
            window.removeEventListener('focus', update);
        };
    }, [
        me,
        messages,
        selectedPeerId,
        connected,
        mobileView,
        mobileChatOpen,
    ]);

    function previewFor(peerId: number): string {
        if (!me) return '';

        const history = readOfflineMessages(
            me.id, peerId
        );
        const confirmed = history.at(-1);

        const queued = pendingMessages
            .filter(item => item.toUserId === peerId)
            .at(-1);

        if (
            queued &&
            (!confirmed ||
                Date.parse(queued.createdAt) >=
                Date.parse(confirmed.createdAt))
        ) {
            return `Вы: ${queued.text}`;
        }

        if (!confirmed) return 'Нет сообщений';

        return (
            (confirmed.senderId === me.id
                ? 'Вы: ' : '') + confirmed.text
        );
    }

    useEffect(() => {
        let active = true;

        async function restoreSession() {
            if (isBundledNative()) {
                try {
                    await restoreIosSnapshot();
                    await restoreNativeSession();
                } catch (error) {
                    console.warn(
                        'Native session restore failed',
                        error
                    );
                }
            }

            const cached = readOfflineUser();

            let status: number | 'unreachable' = 'unreachable';
            let serverUser: User | null = null;

            const controller = new AbortController();

            const timer = window.setTimeout(() => {
                controller.abort();
            }, 4000);

            try {
                const response = await apiFetch('/api/auth/me', {
                    cache: 'no-store',
                    signal: controller.signal,
                });

                status = response.status;

                if (response.ok) {
                    const result = await response.json() as {
                        user: User;
                    };

                    serverUser = result.user;
                }
            } catch {
                status = 'unreachable';
            } finally {
                window.clearTimeout(timer);
            }

            if (!active) return;

            const result = decideSession(
                status,
                cached,
                serverUser
            );

            if (
                result.invalidate &&
                cached &&
                !isBundledNative()
            ) {
                clearOfflineCache(cached.id);
            }

            if (result.user && !result.offline) {
                saveOfflineUser(result.user);
            }

            setMe(result.user);
            setOfflinePreview(result.offline);

            if (!result.user && status !== 401) {
                setError(
                    'Сервер недоступен. Для первого входа нужна связь.'
                );
            }

            setLoading(false);
        }

        void restoreSession();

        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        if (!me) return;

        let active = true;


        const cachedContacts = readChatList(me.id);

        setPeers(cachedContacts);

        if (
            cachedContacts.length > 0 &&
            selectedPeerRef.current === null
        ) {
            selectedPeerRef.current = cachedContacts[0].id;
            setSelectedPeerId(cachedContacts[0].id);
        }

        function refreshContacts() {
            void apiGet<{ users: ChatPeer[] }>('/api/users')
                .then(({ users }) => {
                    if (!active) return;

                    const ordered = sortChatList(users);

                    saveChatList(me.id, ordered);
                    saveOfflineContacts(me.id, ordered);
                    setPeers(ordered);

                    if (
                        ordered.length > 0 &&
                        selectedPeerRef.current === null
                    ) {
                        selectedPeerRef.current = ordered[0].id;
                        setSelectedPeerId(ordered[0].id);
                    }
                })
                .catch(() => {
                    if (
                        active &&
                        cachedContacts.length === 0
                    ) {
                        setError(
                            'Не удалось загрузить список чатов'
                        );
                    }
                });
        }

        refreshContacts();

        const socket = connectToServer(setConnected);
        socketRef.current = socket;

        const relayTransport = createRelayTransport(
            me.id,
            import.meta.env.VITE_CAMPLINK_RELAY_URL ?? ''
        );

        const relayedInSession = new Set<string>();
        const rejectedInSession = new Set<string>();

        setRejectedMessageIds([]);

        async function refreshRelayCredential() {
            try {
                const response = await apiFetch(
                    '/api/relay/credential',
                    { cache: 'no-store' }
                );

                if (!response.ok) return;

                const credential =
                    await response.json() as RelayCredential;

                if (active) {
                    saveRelayCredential(me.id, credential);
                }
            } catch {
                // Existing credential stays available offline.
            }
        }

        void refreshRelayCredential();

        const internetTransport: MessageTransport = {
            id: 'primary-internet',
            kind: 'internet',
            priority: 10,

            async isAvailable() {
                return socket.connected;
            },

            async send(message) {
                return new Promise((resolve, reject) => {
                    socket.timeout(5000).emit(
                        'chat:send',
                        {
                            toUserId: message.toUserId,
                            clientMessageId: message.clientMessageId,
                            text: message.text,
                            clientCreatedAt: message.createdAt,
                            replyToMessageId: message.replyToMessageId,
                        },
                        (
                            error: Error | null,
                            response?: SendResponse
                        ) => {
                            if (error) {
                                reject(error);
                                return;
                            }

                            if (!response) {
                                reject(
                                    new Error('No server acknowledgement')
                                );
                                return;
                            }

                            resolve(response);
                        }
                    );
                });
            },
        };

        setPendingMessages(readOutbox(me.id));

        let flushing = false;

        async function drainQueue() {
            if (!active || flushing) {
                return;
            }

            flushing = true;

            try {

                while (active) {
                    const next = selectNextPendingMessage(
                        readOutbox(me.id),
                        socket.connected,
                        relayedInSession,
                        rejectedInSession
                    );

                    if (!next) break;

                    const result = await deliverMessage(next, [
                        internetTransport,
                        relayTransport,
                    ]);

                    if (!active) break;

                    if (result.status === 'relayed') {
                        relayedInSession.add(next.clientMessageId);
                        continue;
                    }

                    if (result.status !== 'sent') {
                        if (result.status === 'rejected') {
                            rejectedInSession.add(
                                next.clientMessageId
                            );

                            setRejectedMessageIds(current => [
                                ...new Set([
                                    ...current,
                                    next.clientMessageId,
                                ]),
                            ]);

                            setError(
                                'Некоторые сообщения не доставлены. ' +
                                'Они сохранены в очереди.'
                            );

                            continue;
                        }

                        break;
                    }

                    const response: SendResponse = {
                        ok: true,
                        message: result.message,
                    };

                    if (!active) break;

                    if (!response?.ok || !response.message) {
                        break;
                    }

                    try {
                        setPendingMessages(
                            removeOutboxMessage(
                                me.id,
                                next.clientMessageId
                            )
                        );
                    } catch {
                        setError(
                            'Не удалось обновить локальную очередь'
                        );
                        break;
                    }

                    const message = response.message;
                    saveOfflineMessages(
                        me.id,
                        message.recipientId,
                        [message]
                    );

                    snapshotChatNow(me.id);

                    const peerId = selectedPeerRef.current;

                    if (
                        peerId !== null &&
                        belongsToChat(message, me.id, peerId)
                    ) {
                        setMessages((current) =>
                            mergeMessages(current, [message])
                        );
                    }
                }
            } finally {
                flushing = false;
            }
        }

        drainQueueRef.current = () => {
            void drainQueue();
        };

        socket.on('presence:snapshot', (
            payload: { userIds?: unknown }
        ) => {
            if (!Array.isArray(payload?.userIds)) return;

            setOnlineIds(
                payload.userIds.filter(
                    (id): id is number =>
                        Number.isSafeInteger(id) && id > 0
                )
            );
        });

        socket.on('presence:update', (
            payload: { userId?: unknown; online?: unknown }
        ) => {
            const id = payload?.userId;

            if (
                typeof id !== 'number' ||
                !Number.isSafeInteger(id) ||
                id <= 0 ||
                typeof payload.online !== 'boolean'
            ) return;

            setOnlineIds(current =>
                payload.online
                    ? [...new Set([...current, id])]
                    : current.filter(item => item !== id)
            );
        });

        socket.on('disconnect', () => {
            setOnlineIds([]);
        });

        socket.on('chat:read', (receipt: ReadReceipt) => {
            if (
                !active ||
                !Number.isSafeInteger(receipt?.readerId) ||
                receipt.readerId === me.id
            ) {
                return;
            }

            const history = readOfflineMessages(
                me.id, receipt.readerId
            );

            const updated = applyReadReceipt(
                history, me.id, receipt
            );

            if (updated !== history) {
                saveOfflineMessages(
                    me.id,
                    receipt.readerId,
                    updated
                );
                snapshotChatNow(me.id);
            }

            if (
                selectedPeerRef.current === receipt.readerId
            ) {
                setMessages(current =>
                    applyReadReceipt(
                        current, me.id, receipt
                    )
                );
            }
        });

        socket.on(
            'chat:reaction',
            (update: ReactionUpdate) => {
                if (
                    !active ||
                    !Number.isSafeInteger(update?.messageId)
                ) {
                    return;
                }

                const peerId =
                    update.senderId === me.id
                        ? update.recipientId
                        : update.senderId;

                if (
                    !Number.isSafeInteger(peerId) ||
                    peerId <= 0 ||
                    peerId === me.id
                ) {
                    return;
                }

                const cached = readOfflineMessages(
                    me.id, peerId
                );

                const updated = applyReactionUpdate(
                    cached, update
                );

                if (updated !== cached) {
                    saveOfflineMessages(
                        me.id, peerId, updated
                    );
                    snapshotChatNow(me.id);
                }

                if (selectedPeerRef.current === peerId) {
                    setMessages(current =>
                        applyReactionUpdate(current, update)
                    );
                }
            }
        );

        socket.on(
            'chat:unread:snapshot',
            (payload: { items?: unknown }) => {
                if (!active) return;

                const counts = normalizeUnreadCounts(
                    payload?.items
                );

                setUnreadCounts(counts);
                saveUnreadCounts(me.id, counts);
            }
        );

        socket.on('chat:unread', (payload: unknown) => {
            if (!active) return;

            setUnreadCounts(current => {
                const next = updateUnreadCount(
                    current, payload
                );

                if (next !== current) {
                    saveUnreadCounts(me.id, next);
                }

                return next;
            });
        });



        socket.on('chat:hidden', (event: {
            peerId: number;
            messageId: number;
        }) => {
            if (
                !active ||
                !Number.isSafeInteger(event?.peerId) ||
                event.peerId <= 0 ||
                !Number.isSafeInteger(event?.messageId) ||
                event.messageId <= 0
            ) {
                return;
            }

            hideOfflineMessageForUser(
                me.id,
                event.peerId,
                event.messageId
            );

            snapshotChatNow(me.id);

            if (selectedPeerRef.current === event.peerId) {
                setMessages(current =>
                    current.filter(
                        item => item.id !== event.messageId
                    )
                );

                setReplyTo(current =>
                    current?.id === event.messageId
                        ? null
                        : current
                );

                setReactionMenuMessageId(current =>
                    current === event.messageId
                        ? null
                        : current
                );
            }

            setPeers(current => [...current]);
        });

        socket.on('chat:cleared', (event: {
            peerId: number;
            hiddenThroughMessageId: number;
        }) => {
            if (
                !active ||
                !Number.isSafeInteger(event?.peerId) ||
                event.peerId <= 0 ||
                !Number.isSafeInteger(
                    event?.hiddenThroughMessageId
                ) ||
                event.hiddenThroughMessageId < 0
            ) {
                return;
            }

            hideOfflineChatForUser(
                me.id,
                event.peerId,
                event.hiddenThroughMessageId
            );

            snapshotChatNow(me.id);

            setPeers(current => {
                const next = current.filter(
                    peer => peer.id !== event.peerId
                );

                saveChatList(me.id, next);
                saveOfflineContacts(me.id, next);

                return next;
            });

            if (selectedPeerRef.current === event.peerId) {
                selectedPeerRef.current = null;
                setSelectedPeerId(null);
                setMobileChatOpen(false);
                setMessages([]);
                setDraft('');
                setReplyTo(null);
                setReactionMenuMessageId(null);
                setNewMessageAtBottom(null);
            }
        });

        socket.on('chat:deleted', (event: {
            messageId: number;
            senderId: number;
            recipientId: number;
            deletedForAllAt: string;
        }) => {
            if (
                !active ||
                !Number.isSafeInteger(event?.messageId) ||
                event.messageId <= 0 ||
                typeof event.deletedForAllAt !== 'string' ||
                !Number.isFinite(
                    Date.parse(event.deletedForAllAt)
                )
            ) {
                return;
            }

            const peerId = event.senderId === me.id
                ? event.recipientId
                : event.recipientId === me.id
                    ? event.senderId
                    : null;

            if (
                peerId === null ||
                !Number.isSafeInteger(peerId) ||
                peerId <= 0
            ) {
                return;
            }

            recallOfflineMessage(
                me.id,
                peerId,
                event.messageId,
                event.deletedForAllAt
            );

            snapshotChatNow(me.id);

            if (selectedPeerRef.current === peerId) {
                setMessages(current => current.map(message => {
                    if (message.id === event.messageId) {
                        return {
                            ...message,
                            text: 'Сообщение удалено',
                            deletedForAllAt:
                                event.deletedForAllAt,
                            media: undefined,
                            reactions: [],
                        };
                    }

                    if (
                        message.replyToMessageId ===
                        event.messageId
                    ) {
                        return {
                            ...message,
                            replyToText: 'Сообщение удалено',
                        };
                    }

                    return message;
                }));

                setReplyTo(current =>
                    current?.id === event.messageId
                        ? null
                        : current
                );
            }

            // Refresh the conversation preview.
            setPeers(current => [...current]);
        });

        socket.on('chat:new', (message: ChatMessage) => {

            const partnerId =
                message.senderId === me.id
                    ? message.recipientId
                    : message.senderId;

            const alreadyKnown = readOfflineMessages(
                me.id,
                partnerId
            ).some(existing => existing.id === message.id);

            const stored = saveOfflineMessages(
                me.id,
                partnerId,
                [message]
            );

            snapshotChatNow(me.id);

            const visibleMessage = stored.find(
                item => item.id === message.id
            );

            if (
                !visibleMessage ||
                visibleMessage.deletedForAllAt
            ) {
                return;
            }

            setPeers(current => sortChatList(
                current.map(peer =>
                    peer.id === partnerId
                        ? {
                            ...peer,
                            lastMessageId: Math.max(
                                peer.lastMessageId ?? 0,
                                message.id
                            ),
                        }
                        : peer
                )
            ));

            refreshContacts();

            if (
                message.senderId === me.id &&
                partnerId === selectedPeerRef.current
            ) {
                void listScheduledMessages(partnerId)
                    .then(items => setScheduledMessages(items))
                    .catch(() => {});
            }

            const viewingSenderChat =
                message.senderId === selectedPeerRef.current &&
                document.querySelector('.settings-screen') === null &&
                document.querySelector(
                    '.messenger.is-mobile.mobile-contacts-open'
                ) === null;

            const notice = decideIncomingNotice({
                isOwnMessage: message.senderId === me.id,
                appVisible:
                    document.visibilityState === 'visible',
                alreadyKnown,
                viewingSenderChat,
                nearBottom: nearBottomRef.current,
            });

            if (notice === 'toast') {
                const sender = peersRef.current.find(
                    peer => peer.id === message.senderId
                );

                setToast({
                    peerId: message.senderId,
                    name:
                        sender?.displayName ??
                        sender?.username ??
                        'Новое сообщение',
                    text: visibleMessage.text,
                });
            }

            if (notice === 'bottom') {
                setNewMessageAtBottom({
                    peerId: message.senderId,
                    text: visibleMessage.text,
                });
            }

            if (notice !== 'none') {
                playNotificationSound();
            }

            if (message.senderId === me.id) {
                const queued = readOutbox(me.id);

                if (
                    queued.some(
                        (item) =>
                            item.clientMessageId ===
                            message.clientMessageId
                    )
                ) {
                    try {
                        setPendingMessages(
                            removeOutboxMessage(
                                me.id,
                                message.clientMessageId
                            )
                        );

                        rejectedInSession.delete(
                            message.clientMessageId
                        );

                        setRejectedMessageIds(current =>
                            current.filter(
                                id => id !== message.clientMessageId
                            )
                        );

                        snapshotChatNow(me.id);
                    } catch {
                        // The message remains queued for a safe retry.
                    }
                }
            }

            const peerId = selectedPeerRef.current;

            if (
                peerId !== null &&
                belongsToChat(message, me.id, peerId)
            ) {
                setMessages((current) =>
                    mergeMessages(current, [visibleMessage])
                );
            }
        });

        socket.on('connect', () => {
            refreshContacts();
            relayedInSession.clear();
            rejectedInSession.clear();
            setRejectedMessageIds([]);
            void refreshRelayCredential();
            setOfflinePreview(false);
            void drainQueue();
            const peerId = selectedPeerRef.current;

            if (peerId === null) return;

            apiGet<{ messages: ChatMessage[]; visibility?: ChatVisibility }>(
                `/api/messages/${peerId}`
            )
                .then(({ messages: history, visibility }) => {
                    if (!active) return;

                    const cached = replaceOfflineMessages(
                        me.id,
                        peerId,
                        history,
                        undefined,
                        visibility
                    );

                    if (selectedPeerRef.current === peerId) {
                        setMessages(cached);
                    }
                })
                .catch(() => {});
        });

        socket.on('connect_error', (socketError: Error) => {
            if (socketError.message !== 'Unauthorized') {
                return;
            }

            if (!active) return;

            if (isBundledNative()) {
                void clearNativeSession().catch(
                    error => console.warn(
                        'Native session cleanup failed',
                        error
                    )
                );
            } else {
                clearOfflineCache(me.id);
            }

            clearRelayCredential(me.id);
            setRegisterMode(false);
            setMe(null);
            setQueuedMedia([]);
            setPeers([]);
            setMessages([]);
            setConnected(false);
            setOfflinePreview(false);
            setError('Сессия истекла. Войдите снова.');
        });

        const retryTimer = window.setInterval(() => {
            void drainQueue();
        }, 10000);

        return () => {
            active = false;
            window.clearInterval(retryTimer);
            drainQueueRef.current = () => {};
            socket.disconnect();
            socketRef.current = null;
            setConnected(false);
        };
    }, [me]);

    useEffect(() => {
        if (!me || selectedPeerId === null) return;

        let active = true;

        setMessages(
            readOfflineMessages(me.id, selectedPeerId)
        );

        apiGet<{ messages: ChatMessage[]; visibility?: ChatVisibility }>(
            `/api/messages/${selectedPeerId}`
        )
            .then(({ messages: history, visibility }) => {
                if (!active) return;

                const cached = replaceOfflineMessages(
                    me.id,
                    selectedPeerId,
                    history,
                    undefined,
                    visibility
                );

                setMessages(cached);
            })
            .catch(() => {
                if (
                    active &&
                    readOfflineMessages(
                        me.id,
                        selectedPeerId
                    ).length === 0
                ) {
                    setError('История пока недоступна');
                }
            });

        return () => {
            active = false;
        };
    }, [me, selectedPeerId]);

    function chooseReply(message: ChatMessage) {
        setReplyTo(message);
        setReactionMenuMessageId(null);
        composerInputRef.current?.focus({
            preventScroll: true,
        });
    }

    function reactToMessage(
        messageId: number,
        emoji: string
    ) {
        setReactionMenuMessageId(null);

        const socket = socketRef.current;

        if (!socket?.connected) {
            setError(
                'Для отправки реакции нужна связь'
            );
            return;
        }

        socket.timeout(5000).emit(
            'chat:reaction',
            { messageId, emoji },
            (
                error: Error | null,
                response?: { ok?: boolean }
            ) => {
                if (error || !response?.ok) {
                    setError(
                        'Не удалось сохранить реакцию'
                    );
                }
            }
        );
    }


    function openMessageDeletion(message: ChatMessage) {
        if (!me || selectedPeerId === null) return;

        composerInputRef.current?.blur();
        setReactionMenuMessageId(null);
        setDeletionError('');

        setDeletionTarget({
            kind: 'message',
            peerId: selectedPeerId,
            messageId: message.id,
            isAuthor: message.senderId === me.id,
            recalled: Boolean(message.deletedForAllAt),
        });
    }

    function openChatDeletion(peerId: number) {
        composerInputRef.current?.blur();
        setReactionMenuMessageId(null);
        setDeletionError('');
        setDeletionTarget({
            kind: 'chat',
            peerId,
        });
    }

    async function performDeletion(choice: DeleteChoice) {
        const target = deletionTarget;

        if (!me || !target || deletionBusy) return;

        if (
            choice === 'all' &&
            (
                target.kind !== 'message' ||
                !target.isAuthor ||
                target.recalled
            )
        ) {
            return;
        }

        let route: string;

        if (choice === 'chat' && target.kind === 'chat') {
            route = `/api/chats/${target.peerId}`;
        } else if (
            choice !== 'chat' &&
            target.kind === 'message'
        ) {
            route = `/api/messages/${target.messageId}` +
                (choice === 'all' ? '/all' : '');
        } else {
            return;
        }

        setDeletionBusy(true);
        setDeletionError('');

        try {
            const response = await apiFetch(route, {
                method: 'DELETE',
            });

            if (!response.ok) {
                throw new Error(
                    `Deletion rejected: ${response.status}`
                );
            }

            const result = await response.json() as {
                hiddenThroughMessageId?: number;
                deletedForAllAt?: string;
            };

            if (choice === 'chat') {
                const through =
                    result.hiddenThroughMessageId;

                if (
                    typeof through !== 'number' ||
                    !Number.isSafeInteger(through) ||
                    through < 0
                ) {
                    throw new Error('Invalid chat response');
                }

                hideOfflineChatForUser(
                    me.id,
                    target.peerId,
                    through
                );

                snapshotChatNow(me.id);

                setPeers(current => {
                    const next = current.filter(
                        peer => peer.id !== target.peerId
                    );

                    saveChatList(me.id, next);
                    saveOfflineContacts(me.id, next);

                    return next;
                });

                if (selectedPeerRef.current === target.peerId) {
                    selectedPeerRef.current = null;
                    setSelectedPeerId(null);
                    setMobileChatOpen(false);
                    setMessages([]);
                    setDraft('');
                    setReplyTo(null);
                    setReactionMenuMessageId(null);
                    setNewMessageAtBottom(null);
                }
            } else if (target.kind === 'message') {
                const messageId = target.messageId;

                if (choice === 'me') {
                    hideOfflineMessageForUser(
                        me.id,
                        target.peerId,
                        messageId
                    );

                    snapshotChatNow(me.id);

                    if (selectedPeerRef.current === target.peerId) {
                        setMessages(current =>
                            current.filter(item =>
                                item.id !== messageId
                            )
                        );

                        setReplyTo(current =>
                            current?.id === messageId
                                ? null
                                : current
                        );
                    }
                } else {
                    const at = result.deletedForAllAt;

                    if (
                        typeof at !== 'string' ||
                        !Number.isFinite(Date.parse(at))
                    ) {
                        throw new Error(
                            'Invalid recall response'
                        );
                    }

                    recallOfflineMessage(
                        me.id,
                        target.peerId,
                        messageId,
                        at
                    );

                    snapshotChatNow(me.id);

                    if (selectedPeerRef.current === target.peerId) {
                        setMessages(current =>
                            current.map(message => {
                                if (message.id === messageId) {
                                    return {
                                        ...message,
                                        text: 'Сообщение удалено',
                                        deletedForAllAt: at,
                                        media: undefined,
                                        reactions: [],
                                    };
                                }

                                if (
                                    message.replyToMessageId ===
                                    messageId
                                ) {
                                    return {
                                        ...message,
                                        replyToText:
                                            'Сообщение удалено',
                                    };
                                }

                                return message;
                            })
                        );

                        setReplyTo(current =>
                            current?.id === messageId
                                ? null
                                : current
                        );
                    }
                }

                setPeers(current => [...current]);
            }

            setDeletionTarget(null);
            setDeletionError('');
        } catch {
            setDeletionError(
                'Не удалось удалить. Проверьте соединение и повторите.'
            );
        } finally {
            setDeletionBusy(false);
        }
    }

    function clearMessageTimer() {
        if (longPressTimerRef.current !== null) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    }

    function cancelMessageTouch() {
        clearMessageTimer();
        messageTouchRef.current = null;
    }

    function beginMessageTouch(
        message: ChatMessage,
        event: ReactTouchEvent<HTMLDivElement>
    ) {
        const touch = event.touches[0];
        if (!touch) return;

        const target = event.target;

        if (
            target instanceof Element &&
            target.closest('button, input, a, [role="slider"]')
        ) {
            cancelMessageTouch();
            return;
        }

        clearMessageTimer();
        setReactionMenuMessageId(null);

        messageTouchRef.current = {
            message,
            x: touch.clientX,
            y: touch.clientY,
            held: false,
        };

        longPressTimerRef.current =
            window.setTimeout(() => {
                const current = messageTouchRef.current;

                if (
                    current &&
                    current.message.id === message.id
                ) {
                    current.held = true;
                    setReactionMenuMessageId(message.id);
                }
            }, 500);
    }

    function moveMessageTouch(
        event: ReactTouchEvent<HTMLDivElement>
    ) {
        const current = messageTouchRef.current;
        const touch = event.touches[0];

        if (!current || !touch) return;

        if (
            Math.abs(touch.clientX - current.x) > 14 ||
            Math.abs(touch.clientY - current.y) > 14
        ) {
            clearMessageTimer();
        }
    }

    function endMessageTouch(
        event: ReactTouchEvent<HTMLDivElement>
    ) {
        const current = messageTouchRef.current;
        const touch = event.changedTouches[0];

        cancelMessageTouch();

        if (!current || !touch || current.held) {
            return;
        }

        const dx = touch.clientX - current.x;
        const dy = touch.clientY - current.y;

        // Свайп от края принадлежит навигации.
        if (
            mobileView &&
            current.x <= 30 &&
            dx > 30
        ) {
            return;
        }

        if (
            isRightSwipe(dx, dy) &&
            !current.message.deletedForAllAt
        ) {
            chooseReply(current.message);
            return;
        }

        if (
            Math.abs(dx) > 18 ||
            Math.abs(dy) > 18
        ) {
            return;
        }

        const now = Date.now();
        const previous = lastTapRef.current;

        if (
            previous?.id === current.message.id &&
            now - previous.at <= 340
        ) {
            lastTapRef.current = null;

            reactToMessage(
                current.message.id,
                ACKNOWLEDGED_REACTION
            );
        } else {
            lastTapRef.current = {
                id: current.message.id,
                at: now,
            };
        }
    }

    function returnToChats() {
        setNewMessageAtBottom(null);
        if (recordingVoice || voiceStartPendingRef.current) {
            stopVoiceRecording(true);
        }
        cancelMessageTouch();
        setReactionMenuMessageId(null);
        setReplyTo(null);
        setMobileChatOpen(false);
    }

    function beginEdgeSwipe(
        event: ReactTouchEvent<HTMLElement>
    ) {
        if (!mobileView || !mobileChatOpen) return;

        const touch = event.touches[0];

        edgeTouchRef.current =
            touch && touch.clientX <= 30
                ? {
                    x: touch.clientX,
                    y: touch.clientY,
                    dragging: false,
                }
                : null;
    }

    function moveEdgeSwipe(
        event: ReactTouchEvent<HTMLElement>
    ) {
        const start = edgeTouchRef.current;
        const touch = event.touches[0];

        if (!start || !touch) return;

        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;

        // Leave vertical scrolling untouched.
        if (
            !start.dragging &&
            Math.abs(dy) > 20 &&
            Math.abs(dy) > Math.abs(dx)
        ) {
            edgeTouchRef.current = null;
            return;
        }

        if (dx <= 8 || Math.abs(dy) > 45) return;

        start.dragging = true;

        const offset = Math.min(
            event.currentTarget.clientWidth,
            Math.max(0, dx)
        );

        event.currentTarget.style.setProperty(
            '--camplink-chat-swipe-x',
            `${offset}px`
        );

        event.currentTarget.classList.add(
            'is-edge-swiping'
        );
    }

    function clearEdgeSwipe(
        panel: HTMLElement
    ) {
        panel.classList.remove('is-edge-swiping');
        panel.style.removeProperty(
            '--camplink-chat-swipe-x'
        );
    }

    function endEdgeSwipe(
        event: ReactTouchEvent<HTMLElement>
    ) {
        const start = edgeTouchRef.current;
        edgeTouchRef.current = null;

        const panel = event.currentTarget;
        const touch = event.changedTouches[0];

        if (!start || !touch) {
            clearEdgeSwipe(panel);
            return;
        }

        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;

        if (isBackSwipe(start.x, dx, dy)) {
            // Keep the panel at the finger position
            // until React has committed the route change.
            returnToChats();

            window.requestAnimationFrame(() => {
                clearEdgeSwipe(panel);
            });
        } else {
            // Not far enough: smoothly return to chat.
            clearEdgeSwipe(panel);
        }
    }

    function cancelEdgeSwipe(
        event: ReactTouchEvent<HTMLElement>
    ) {
        edgeTouchRef.current = null;
        clearEdgeSwipe(event.currentTarget);
    }

    function handleMessageScroll() {
        const list = messageListRef.current;
        if (!list) return;

        const remaining =
            list.scrollHeight -
            list.clientHeight -
            list.scrollTop;

        const nearBottom = remaining <= 100;
        nearBottomRef.current = nearBottom;

        setShowJumpToBottom(
            !nearBottom &&
            list.scrollHeight > list.clientHeight + 120
        );

        if (nearBottom) {
            setNewMessageAtBottom(null);
            markVisibleMessagesRead();
        }
    }

    function scrollToChatBottom(
        behavior: ScrollBehavior = 'smooth'
    ) {
        const list = messageListRef.current;
        if (!list) return;

        nearBottomRef.current = true;
        setShowJumpToBottom(false);
        setNewMessageAtBottom(null);

        list.scrollTo({
            top: list.scrollHeight,
            behavior: window.matchMedia(
                '(prefers-reduced-motion: reduce)'
            ).matches ? 'auto' : behavior,
        });
    }

    useEffect(() => {
        const list = messageListRef.current;
        if (!list) return;

        const peerChanged =
            previousScrollPeerRef.current !== selectedPeerId;

        previousScrollPeerRef.current = selectedPeerId;

        const sent = forceScrollAfterSendRef.current;
        forceScrollAfterSendRef.current = false;

        if (peerChanged) {
            nearBottomRef.current = true;
            setShowJumpToBottom(false);

            list.scrollTo({
                top: list.scrollHeight,
                behavior: 'instant',
            });
            return;
        }

        if (sent) {
            scrollToChatBottom('smooth');
            return;
        }

        // Не мешаем человеку читать старые сообщения.
        if (nearBottomRef.current) {
            list.scrollTo({
                top: list.scrollHeight,
                behavior: 'instant',
            });
        } else {
            handleMessageScroll();
        }
    }, [
        messages,
        pendingMessages,
        selectedPeerId,
        mobileChatOpen,
    ]);

    useEffect(() => {
        if (
            !me ||
            selectedPeerId === null ||
            !connected ||
            (mobileView && !mobileChatOpen)
        ) {
            return;
        }

        // Run after the messages have been laid out
        // and the chat has had a chance to scroll.
        const frame = window.requestAnimationFrame(() => {
            const list = messageListRef.current;
            if (!list) return;

            const remaining =
                list.scrollHeight -
                list.clientHeight -
                list.scrollTop;

            if (remaining <= 100) {
                nearBottomRef.current = true;
                markVisibleMessagesRead();
            }
        });

        return () => {
            window.cancelAnimationFrame(frame);
        };
    }, [
        me,
        messages,
        selectedPeerId,
        connected,
        mobileView,
        mobileChatOpen,
    ]);

    function selectPeer(id: number) {
        setNewMessageAtBottom(null);
        if (
            (recordingVoice || voiceStartPendingRef.current) &&
            selectedPeerRef.current !== id
        ) {
            stopVoiceRecording(true);
        }
        setMobileChatOpen(true);

        if (selectedPeerRef.current === id) {
            return;
        }

        selectedPeerRef.current = id;
        setSelectedPeerId(id);
        setReplyTo(null);
        setReactionMenuMessageId(null);

        setMessages(
            me ? readOfflineMessages(me.id, id) : []
        );

        setDraft('');
        setError('');
    }

    async function handleChooseContact(
        user: FoundUser,
        openChat: boolean
    ): Promise<void> {
        if (!me) throw new Error('Not authenticated');

        // Existing conversation: open immediately.
        // Do not make unnecessary network requests.
        const alreadyInChats = peers.some(
            peer => peer.id === user.id
        );

        if (alreadyInChats) {
            if (openChat) {
                selectPeer(user.id);
            }
            return;
        }

        // New contact: save it on the server first.
        await apiPost('/api/contacts', {
            peerId: user.id,
        });

        const response = await apiGet<{
            users: ChatPeer[];
        }>('/api/users');

        const ordered = sortChatList(response.users);

        saveChatList(me.id, ordered);
        saveOfflineContacts(me.id, ordered);
        setPeers(ordered);

        if (openChat) {
            selectPeer(user.id);
        }
    }

    async function handleRegister(
        values: RegistrationPayload
    ): Promise<void> {
        setError('');

        const native = isBundledNative();
        let response: Response;

        try {
            response = await apiFetch(
                native
                    ? '/api/auth/native-register'
                    : '/api/auth/register',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(values),
                }
            );
        } catch {
            setError(
                'Нет соединения с сервером. Попробуйте ещё раз.'
            );
            throw new Error('Network error');
        }

        if (!response.ok) {
            const message =
                response.status === 409
                    ? 'Никнейм, телефон или email уже используется'
                    : response.status === 429
                        ? 'Слишком много попыток. Попробуйте позже.'
                        : response.status === 400
                            ? 'Проверьте правильность введённых данных'
                            : 'Не удалось создать аккаунт';

            setError(message);
            throw new Error(message);
        }

        const result = await response.json() as {
            user: User;
            token?: string;
            expiresInSeconds?: number;
        };

        if (native) {
            try {
                await saveNativeSession(
                    result.token ?? '',
                    result.expiresInSeconds ?? 0
                );
            } catch {
                setError(
                    'Аккаунт создан, но сессия не сохранилась. ' +
                    'Войдите через форму входа.'
                );
                throw new Error('Native session save failed');
            }
        }

        setRegisterMode(false);
        saveOfflineUser(result.user);
        setOfflinePreview(false);
        setMe(result.user);
        setPasskeyOfferUserId(result.user.id);
    }

    async function handleLogin({
        identifier,
        password,
    }: LoginCredentials): Promise<boolean> {
        setError('');

        try {
            const native = isBundledNative();

            const response = await apiFetch(
                native
                    ? '/api/auth/native-login'
                    : '/api/auth/login',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        username: identifier,
                        password,
                    }),
                }
            );

            if (!response.ok) {
                setError(
                    response.status === 429
                        ? 'Слишком много попыток. Попробуйте позже.'
                        : response.status >= 500
                            ? 'Сервер временно недоступен'
                            : 'Неверный email, телефон или пароль'
                );
                return false;
            }

            const result = await response.json() as {
                user: User;
                token?: string;
                expiresInSeconds?: number;
            };

            if (native) {
                try {
                    await saveNativeSession(
                        result.token ?? '',
                        result.expiresInSeconds ?? 0
                    );
                } catch {
                    setError('Не удалось сохранить защищённую сессию');
                    return false;
                }
            }

            setRegisterMode(false);
            saveOfflineUser(result.user);
            setOfflinePreview(false);
            setMe(result.user);
            setPasskeyOfferUserId(result.user.id);
            return true;
        } catch {
            setError(
                'Нет соединения с сервером. Попробуйте ещё раз.'
            );
            return false;
        }
    }

    async function handlePasskeyLogin(): Promise<boolean> {
        setError('');

        try {
            const result = await loginWithCampLinkPasskey();

            if (isBundledNative()) {
                await saveNativeSession(
                    result.token ?? '',
                    result.expiresInSeconds ?? 0
                );
            }

            setRegisterMode(false);
            saveOfflineUser(result.user);
            setOfflinePreview(false);
            setMe(result.user);
            return true;
        } catch {
            setError(
                'Не удалось войти по ключу доступа. ' +
                'Попробуйте вход с паролем.'
            );
            return false;
        }
    }

    async function handleCreatePasskey(): Promise<boolean> {
        setError('');

        try {
            await createCampLinkPasskey();
            return true;
        } catch {
            setError('Не удалось создать ключ доступа');
            return false;
        }
    }

    async function handleLogout(): Promise<boolean> {
        try {
            await apiPost('/api/auth/logout', {});
            await clearNativeSession();
        } catch {
            setError('Не удалось завершить сессию');
            return false;
        }
        if (me) {
            clearOfflineCache(me.id);
            clearRelayCredential(me.id);
            await clearIosSnapshot();
        }
        if (me) {
            clearUnreadCounts(me.id);
        }

        setUnreadCounts({});
        setPendingMessages([]);
        setToast(null);
        setNewMessageAtBottom(null);
        setReplyTo(null);
        setReactionMenuMessageId(null);
        lastReadSentRef.current = null;
        readPendingRef.current = null;
        socketRef.current?.disconnect();
        selectedPeerRef.current = null;
        setRegisterMode(false);
        setMe(null);
        setQueuedMedia([]);
        setPeers([]);
        setSelectedPeerId(null);
        setMobileChatOpen(false);
        setMessages([]);
        setConnected(false);
        setError('');
        setSettingsOpen(false);
        setPasskeyOfferVisible(false);
        setPasskeyOfferUserId(null);
        return true;
    }


    async function preparePhoto(file: File): Promise<Blob> {
        if (
            !file.type.startsWith('image/') ||
            file.size > 30 * 1024 * 1024
        ) {
            throw new Error('Неподдерживаемая фотография');
        }

        const bitmap = await createImageBitmap(file);

        try {
            const scale = Math.min(
                1,
                1920 / Math.max(bitmap.width, bitmap.height)
            );

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(
                1, Math.round(bitmap.width * scale)
            );
            canvas.height = Math.max(
                1, Math.round(bitmap.height * scale)
            );

            const context = canvas.getContext('2d');

            if (!context) {
                throw new Error('Ошибка обработки фотографии');
            }

            context.fillStyle = '#ffffff';
            context.fillRect(
                0, 0, canvas.width, canvas.height
            );
            context.drawImage(
                bitmap, 0, 0, canvas.width, canvas.height
            );

            const result = await new Promise<Blob | null>(
                resolve => canvas.toBlob(
                    resolve, 'image/jpeg', 0.82
                )
            );

            if (!result) {
                throw new Error('Ошибка сжатия фотографии');
            }

            return result;
        } finally {
            bitmap.close();
        }
    }

    async function flushQueuedMedia() {
        if (!me || !connected || mediaSendingRef.current) {
            return;
        }

        const userId = me.id;
        mediaSendingRef.current = true;
        setUploadingMedia(true);

        try {
            while (true) {
                const [item] = await listQueuedMedia(userId);

                if (!item) break;

                const message =
                    await uploadQueuedMedia<ChatMessage>(
                        item,
                        apiFetch,
                        removeQueuedMedia
                    );

                saveOfflineMessages(
                    userId,
                    item.peerId,
                    [message]
                );

                snapshotChatNow(userId);

                if (selectedPeerRef.current === item.peerId) {
                    setMessages(current =>
                        mergeMessages(current, [message])
                    );
                }

                setPeers(current => [...current]);
                forceScrollAfterSendRef.current = true;

                setQueuedMedia(await listQueuedMedia(userId));
            }

            setError('');
        } catch {
            setError(
                'Вложения сохранены в очереди. ' +
                'Отправка повторится при наличии связи.'
            );
        } finally {
            mediaSendingRef.current = false;
            setUploadingMedia(false);

            try {
                setQueuedMedia(await listQueuedMedia(userId));
            } catch {
                setError('Не удалось прочитать очередь вложений');
            }
        }
    }

    async function discardPendingMedia() {
        if (!me || !pendingMedia || uploadingMedia) {
            return;
        }

        try {
            await removeQueuedMedia(
                me.id,
                pendingMedia.clientMessageId
            );

            setQueuedMedia(await listQueuedMedia(me.id));
        } catch {
            setError('Не удалось удалить вложение из очереди');
        }
    }

    async function sendPreparedMedia(
        item: Omit<QueuedMedia, 'userId' | 'createdAt'>
    ) {
        if (!me) return;

        if (
            item.blob.size === 0 ||
            item.blob.size > 8 * 1024 * 1024
        ) {
            setError('Недопустимый размер вложения');
            return;
        }

        try {
            await enqueueMedia({
                ...item,
                userId: me.id,
                createdAt: new Date().toISOString(),
            });
        } catch {
            setError(
                'Не удалось сохранить вложение на устройстве. ' +
                'Проверьте свободное место.'
            );
            return;
        }

        setQueuedMedia(await listQueuedMedia(me.id));
        setReplyTo(null);

        if (!connected) {
            setError(
                'Вложение сохранено на устройстве. ' +
                'Отправим его после восстановления связи.'
            );
            return;
        }

        await flushQueuedMedia();
    }

    async function choosePhoto(file?: File) {
        if (!file || selectedPeerId === null) return;

        if (uploadingMedia) {
            setError('Дождитесь завершения загрузки');
            return;
        }

        try {
            const blob = await preparePhoto(file);

            await sendPreparedMedia({
                blob,
                kind: 'image',
                peerId: selectedPeerId,
                clientMessageId: crypto.randomUUID(),
                replyToMessageId: replyTo?.id ?? null,
            });
        } catch {
            setError(
                'Не удалось обработать фото. ' +
                'Попробуйте JPEG или PNG.'
            );
        }
    }

    function stopVoiceRecording(cancel = false) {
        const recorder = voiceRecorderRef.current;

        // Invalidate an unfinished microphone permission request.
        voiceStartGenerationRef.current += 1;
        voiceDeferredActionRef.current = null;
        voiceGestureRef.current = null;

        setVoiceLocked(false);
        setVoiceGestureActive(false);
        setVoiceGestureHint('holding');

        cancelRecordingRef.current = cancel;

        if (voiceTimerRef.current !== null) {
            window.clearTimeout(voiceTimerRef.current);
            voiceTimerRef.current = null;
        }

        if (recorder?.state === 'recording') {
            recorder.stop();
        }

        voiceStreamRef.current?.getTracks().forEach(
            track => track.stop()
        );

        voiceStreamRef.current = null;
        setRecordingVoice(false);
    }

    function takeDeferredVoiceAction(): VoiceGestureAction | null {
        const action = voiceDeferredActionRef.current;
        voiceDeferredActionRef.current = null;
        return action;
    }

    async function startVoiceRecording() {
        if (
            voiceRecorderRef.current ||
            voiceStartPendingRef.current
        ) {
            setError('Предыдущая запись ещё завершается.');
            return;
        }

        if (
            !me ||
            selectedPeerId === null ||
            uploadingMedia
        ) {
            setError('Сейчас невозможно начать запись');
            return;
        }

        if (
            !navigator.mediaDevices?.getUserMedia ||
            typeof MediaRecorder === 'undefined'
        ) {
            setError('Запись аудио недоступна на устройстве');
            return;
        }

        const generation =
            ++voiceStartGenerationRef.current;

        voiceStartPendingRef.current = true;
        voiceDeferredActionRef.current = null;

        let stream: MediaStream | null = null;

        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
            });

            if (
                generation !== voiceStartGenerationRef.current ||
                document.visibilityState === 'hidden'
            ) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }

            if (voiceDeferredActionRef.current === 'cancel') {
                stream.getTracks().forEach(track => track.stop());
                voiceDeferredActionRef.current = null;
                return;
            }

            const choices = [
                'audio/mp4',
                'audio/webm;codecs=opus',
                'audio/webm',
                'audio/ogg;codecs=opus',
            ];

            const mimeType = choices.find(
                candidate => MediaRecorder.isTypeSupported(
                    candidate
                )
            );

            if (!mimeType) {
                throw new Error('Audio format not supported');
            }

            const recorder = new MediaRecorder(
                stream,
                { mimeType }
            );

            const chunks: Blob[] = [];
            const targetPeerId = selectedPeerId;
            const targetReplyId = replyTo?.id ?? null;

            recorder.ondataavailable = event => {
                if (event.data.size > 0) {
                    chunks.push(event.data);
                }
            };

            recorder.onstop = () => {
                stream?.getTracks().forEach(
                    track => track.stop()
                );

                const cancelled = cancelRecordingRef.current;

                voiceRecorderRef.current = null;
                voiceStreamRef.current = null;
                setRecordingVoice(false);

                if (cancelled || chunks.length === 0) {
                    return;
                }

                const normalizedMime =
                    recorder.mimeType.split(';')[0];

                const blob = new Blob(chunks, {
                    type: normalizedMime,
                });

                void sendPreparedMedia({
                    blob,
                    kind: 'voice',
                    peerId: targetPeerId,
                    clientMessageId: crypto.randomUUID(),
                    replyToMessageId: targetReplyId,
                });
            };

            recorder.onerror = () => {
                cancelRecordingRef.current = true;
                setError('Ошибка записи с микрофона');
                stopVoiceRecording(true);
            };

            cancelRecordingRef.current = false;
            voiceRecorderRef.current = recorder;
            voiceStreamRef.current = stream;

            recorder.start(250);
            setRecordingVoice(true);
            setError('');

            // Maximum recording: 90 seconds.
            voiceTimerRef.current = window.setTimeout(
                () => stopVoiceRecording(),
                90000
            );

            const deferred = takeDeferredVoiceAction();

            if (deferred === 'send') {
                stopVoiceRecording(false);
            } else if (deferred === 'cancel') {
                stopVoiceRecording(true);
            } else if (
                deferred === 'keep' ||
                deferred === 'lock'
            ) {
                setVoiceLocked(true);
            }
        } catch {
            stream?.getTracks().forEach(
                track => track.stop()
            );

            if (
                generation === voiceStartGenerationRef.current
            ) {
                voiceRecorderRef.current = null;
                voiceStreamRef.current = null;
                setRecordingVoice(false);
                setError(
                    'Не удалось начать запись. ' +
                    'Проверьте доступ к микрофону.'
                );
            }
        } finally {
            voiceStartPendingRef.current = false;

            if (!voiceRecorderRef.current) {
                voiceDeferredActionRef.current = null;
            }
        }
    }

    function beginVoicePointer(
        event: ReactPointerEvent<HTMLButtonElement>
    ) {
        if (event.pointerType === 'mouse' || !event.isPrimary) {
            return;
        }

        if (
            voiceRecorderRef.current ||
            voiceStartPendingRef.current
        ) {
            return;
        }

        event.preventDefault();

        lastVoiceTouchAtRef.current = Date.now();

        voiceGestureRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startedAt: performance.now(),
        };

        setVoiceLocked(false);
        setVoiceGestureActive(true);
        setVoiceGestureHint('holding');

        const form = event.currentTarget.closest('form');
        form?.style.setProperty('--voice-lift', '0');
        form?.style.setProperty('--voice-cancel-progress', '0');

        // Capture on the stable form, not the microphone button:
        // the microphone disappears when recording starts.
        try {
            event.currentTarget
                .closest('form')
                ?.setPointerCapture(event.pointerId);
        } catch {
            // Unsupported capture: desktop tap still works.
        }

        void startVoiceRecording();
    }

    function moveVoicePointer(
        event: ReactPointerEvent<HTMLFormElement>
    ) {
        const gesture = voiceGestureRef.current;

        if (!gesture || gesture.pointerId !== event.pointerId) {
            return;
        }

        const lift = Math.min(
            1,
            Math.max(0, (gesture.startY - event.clientY) / 65)
        );
        const cancel = Math.min(
            1,
            Math.max(0, (gesture.startX - event.clientX) / 85)
        );

        event.currentTarget.style.setProperty(
            '--voice-lift',
            String(lift)
        );
        event.currentTarget.style.setProperty(
            '--voice-cancel-progress',
            String(cancel)
        );

        setVoiceGestureHint(
            previewVoiceGesture({
                startX: gesture.startX,
                startY: gesture.startY,
                currentX: event.clientX,
                currentY: event.clientY,
            })
        );
    }

    function completeVoiceGesture(
        action: VoiceGestureAction
    ) {
        if (
            !voiceRecorderRef.current &&
            !voiceStartPendingRef.current
        ) {
            return;
        }

        if (action === 'keep' || action === 'lock') {
            setVoiceLocked(true);
            setVoiceGestureHint('holding');

            if (voiceStartPendingRef.current) {
                voiceDeferredActionRef.current = action;
            }

            return;
        }

        if (voiceRecorderRef.current) {
            stopVoiceRecording(action === 'cancel');
        } else {
            // Permission may still be open on the device.
            voiceDeferredActionRef.current = action;
        }
    }

    function endVoicePointer(
        event: ReactPointerEvent<HTMLFormElement>
    ) {
        const gesture = voiceGestureRef.current;

        if (!gesture || gesture.pointerId !== event.pointerId) {
            return;
        }

        voiceGestureRef.current = null;
        setVoiceGestureActive(false);

        completeVoiceGesture(
            classifyVoiceGesture({
                startX: gesture.startX,
                startY: gesture.startY,
                currentX: event.clientX,
                currentY: event.clientY,
                elapsedMs:
                    performance.now() - gesture.startedAt,
            })
        );
    }

    function cancelVoicePointer(
        event: ReactPointerEvent<HTMLFormElement>
    ) {
        const gesture = voiceGestureRef.current;

        if (!gesture || gesture.pointerId !== event.pointerId) {
            return;
        }

        setVoiceGestureActive(false);
        stopVoiceRecording(true);
    }

    async function handleScheduleMessage(
        scheduledAt: string
    ): Promise<boolean> {
        const text = draft.trim();

        if (
            !me ||
            selectedPeerId === null ||
            !text ||
            text.length > 2000 ||
            replyTo
        ) {
            return false;
        }

        const previous = scheduledSubmissionRef.current;

        const request = previous &&
            previous.recipientId === selectedPeerId &&
            previous.text === text &&
            previous.scheduledAt === scheduledAt
            ? previous
            : {
                clientMessageId: crypto.randomUUID(),
                recipientId: selectedPeerId,
                text,
                scheduledAt,
            };

        scheduledSubmissionRef.current = request;

        try {
            await createScheduledMessage(request);

            const items = await listScheduledMessages(
                request.recipientId
            );

            if (
                selectedPeerRef.current === request.recipientId
            ) {
                setScheduledMessages(items);
            }

            scheduledSubmissionRef.current = null;
            setScheduledDialogOpen(false);
            setDraft('');
            setError('');

            return true;
        } catch {
            setError(
                'Не удалось запланировать отправку. ' +
                'Проверьте соединение с сервером.'
            );

            return false;
        }
    }

    async function handleCancelScheduled(id: number) {
        setCancelingScheduleId(id);

        try {
            await cancelScheduledMessage(id);

            setScheduledMessages(items =>
                items.filter(item => item.id !== id)
            );

            setError('');
        } catch {
            setError('Не удалось отменить отправку');
        } finally {
            setCancelingScheduleId(null);
        }
    }

    function handleSend(event: FormEvent) {
        event.preventDefault();

        const text = draft.trim();

        if (
            !me ||
            !text ||
            text.length > 2000 ||
            selectedPeerId === null
        ) {
            return;
        }

        try {
            const pending = enqueueOutboxMessage(
                me.id,
                {
                    clientMessageId: crypto.randomUUID(),
                    toUserId: selectedPeerId,
                    text,
                    createdAt: new Date().toISOString(),
                    ...(replyTo ? {
                        replyToMessageId: replyTo.id,
                        replyToText: replyTo.text,
                        replyToSenderId: replyTo.senderId,
                    } : {}),
                }
            );

            forceScrollAfterSendRef.current = true;
            setPendingMessages(pending);
            snapshotChatNow(me.id);
            setReplyTo(null);
            setDraft('');
            setError('');

            if (mobileView) {
                composerInputRef.current?.focus({
                    preventScroll: true,
                });
            }

            drainQueueRef.current();
        } catch {
            setError(
                'Не удалось сохранить сообщение на устройстве'
            );
        }
    }


    useEffect(() => {
        if (!me) return;

        let active = true;

        void listQueuedMedia(me.id)
            .then(items => {
                if (active) setQueuedMedia(items);
            })
            .catch(() => {
                if (active) {
                    setError('Не удалось прочитать очередь вложений');
                }
            });

        return () => {
            active = false;
        };
    }, [me]);

    const flushQueuedMediaOnReconnect = useEffectEvent(() => {
        void flushQueuedMedia();
    });

    useEffect(() => {
        if (!me || !connected) return;

        const initial = window.setTimeout(() => {
            flushQueuedMediaOnReconnect();
        }, 0);

        const timer = window.setInterval(() => {
            flushQueuedMediaOnReconnect();
        }, 15000);

        return () => {
            window.clearTimeout(initial);
            window.clearInterval(timer);
        };
    }, [me, connected]);

    if (loading) {
        return <main className="loading">CampLink</main>;
    }

    if (!me) {
        return (
            <main className="login-page">
                <div className="login-card">
                    <button
                        type="button"
                        className="theme-button login-theme-button"
                        onClick={cycleTheme}
                        title={`Тема: ${themeLabel}`}
                        aria-label={`Переключить тему. Сейчас: ${themeLabel}`}
                    >
                        ◐
                    </button>
                    <div className="brand-icon">C</div>
                    <h1>CampLink</h1>
                    <p>Связь без границ.</p>

                    {passwordResetOpen ? (
                        <PasswordResetForm
                            onBack={() => {
                                setPasswordResetOpen(false);
                                setError('');
                            }}
                        />
                    ) : registerMode ? (
                        <RegistrationForm
                            error={error}
                            onSubmit={handleRegister}
                            onBack={() => {
                                setRegisterMode(false);
                                setError('');
                            }}
                        />
                    ) : (
                        <LoginForm
                            error={error}
                            onSubmit={handleLogin}
                            onPasskeyLogin={handlePasskeyLogin}
                            onForgotPassword={() => {
                                setError('');
                                setPasswordResetOpen(true);
                            }}
                            onRegister={() => {
                                setError('');
                                setRegisterMode(true);
                            }}
                        />
                    )}
                </div>
            </main>
        );
    }

    return (
        <main className={`messenger ${mobileView ? 'is-mobile' : ''} ${
            mobileChatOpen ? 'mobile-chat-open' : 'mobile-contacts-open'
        }`}>

            <aside className="sidebar">
                <div className="sidebar-header">
                    <div className="profile-summary">
                        <div
                            className="avatar profile-avatar"
                            title={connected ? 'В сети' : 'Не в сети'}
                        >
                            {(me.displayName ?? me.username)
                                .trim().charAt(0).toUpperCase() || '?'}
                            <span
                                className={`profile-online ${
                                    connected ? 'is-online' : ''
                                }`}
                            />
                        </div>
                        <div className="account-identity">
                            <strong className="account-name">
                                {me.displayName ?? me.username}
                            </strong>
                            <span className="account-user-id">
                                ID: {me.id}
                            </span>
                        </div>
                    </div>

                    <div className="sidebar-actions">
                        <button
                            type="button"
                            className="header-icon-button header-add"
                            aria-label="Новый чат"
                            title="Новый чат"
                            onClick={() => {
                                setSettingsOpen(false);
                                setContactSearchOpen(true);
                            }}
                        >
                            <svg
                                viewBox="0 0 24 24"
                                width="23"
                                height="23"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                aria-hidden="true"
                            >
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            className="header-icon-button"
                            aria-label="Открыть настройки"
                            title="Настройки"
                            onClick={() => {
                                setContactSearchOpen(false);
                                setSettingsOpen(true);
                            }}
                        >
                            <svg
                                viewBox="0 0 24 24"
                                width="22"
                                height="22"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
                                <circle cx="12" cy="12" r="5" />
                                <circle cx="12" cy="12" r="2" />
                            </svg>
                        </button>
                    </div>
                </div>

                <div className="section-heading">
                    Сообщения
                </div>

                <nav className="contact-list">
                    {sortChatList(peers).map((peer) => (
                        <button
                            key={peer.id}
                            type="button"
                            className={`contact ${
                                selectedPeerId === peer.id &&
                                (!mobileView || mobileChatOpen)
                                    ? 'selected'
                                    : ''
                            }${
                                (unreadCounts[peer.id] ?? 0) > 0
                                    ? ' unread'
                                    : ''
                            }`}
                            onClick={() => selectPeer(peer.id)}
                        >
              <span className="avatar">
                {(peer.displayName ?? peer.username)[0].toUpperCase()}
              </span>
                            <span className="contact-info">
                <span className="contact-name-row">
                    <strong>{peer.displayName ?? peer.username}</strong>
                    {onlineIds.includes(peer.id) && (
                        <span
                            className="presence-dot"
                            title="В сети"
                        />
                    )}

                    {(unreadCounts[peer.id] ?? 0) > 0 && (
                        <span
                            className="unread-counter"
                            aria-label={
                                `${unreadCounts[peer.id]} непрочитанных`
                            }
                        >
                            {unreadCounts[peer.id] > 99
                                ? '99+'
                                : unreadCounts[peer.id]}
                        </span>
                    )}
                </span>
                <small className="last-message-preview">
                    {previewFor(peer.id)}
                </small>
              </span>
                        </button>
                    ))}
                </nav>

                {peers.length === 0 && (
                    <p className="empty-contacts">
                        Пока нет переписок. Нажмите «+» вверху.
                    </p>
                )}
            </aside>

            {passkeyOfferVisible && me && (
                <PasskeySetupPrompt
                    onEnable={async () => {
                        const success = await handleCreatePasskey();

                        if (success) {
                            setPasskeyOfferVisible(false);
                            setPasskeyOfferUserId(null);
                        }

                        return success;
                    }}
                    onDismiss={() => {
                        localStorage.setItem(
                            `camplink.passkey-offer.dismissed.v1.${me.id}`,
                            '1'
                        );
                        setPasskeyOfferVisible(false);
                        setPasskeyOfferUserId(null);
                    }}
                />
            )}

            {settingsOpen && (
                <SettingsPage
                    displayName={me.displayName ?? me.username}
                    userId={me.id}
                    themePreference={themePreference}
                    onThemeChange={value => {
                        saveThemePreference(value);
                        setThemePreference(value);
                    }}
                    nativeIos={isNativeIos}
                    pushStatus={pushStatus}
                    onEnablePush={() => void enableIosPush()}
                    onCheckPush={async () => {
                        const response = await apiFetch(
                            '/api/push/status',
                            { cache: 'no-store' }
                        );

                        if (!response.ok) {
                            throw new Error('Push status unavailable');
                        }

                        return (await response.json()) as PushDiagnostics;
                    }}
                    onTestPush={async () => {
                        const response = await apiFetch(
                            '/api/push/test',
                            { method: 'POST' }
                        );

                        if (!response.ok) {
                            throw new Error('Push test unavailable');
                        }

                        return (await response.json()) as PushTestResult;
                    }}
                    onBack={() => setSettingsOpen(false)}
                    onLogout={handleLogout}
                    onCreatePasskey={handleCreatePasskey}
                />
            )}

            {contactSearchOpen && (
                <NewChatDialog
                    existingIds={peers.map(peer => peer.id)}
                    onClose={() =>
                        setContactSearchOpen(false)
                    }
                    onChoose={handleChooseContact}
                />
            )}

            <section
                className="chat"
                onTouchStartCapture={beginEdgeSwipe}
                onTouchMoveCapture={moveEdgeSwipe}
                onTouchEndCapture={endEdgeSwipe}
                onTouchCancelCapture={cancelEdgeSwipe}
            >

                {(showOfflineBanner || offlinePreview) && (
                    <div className="offline-banner" role="status">
                        Нет соединения с сервером.
                        Доступна сохранённая история.
                        Новые сообщения будут отправлены позже.
                    </div>
                )}

                {selectedPeer ? (
                    <>
                        <header className="chat-header">
                            <button
                                type="button"
                                className="mobile-back"
                                onClick={returnToChats}
                                aria-label="Вернуться к списку чатов"
                            >
                                <svg
                                    viewBox="0 0 24 24"
                                    width="25"
                                    height="25"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <path d="m15 18-6-6 6-6" />
                                </svg>
                            </button>

                            <div className="chat-header-identity">
                                <span className="contact-name-row">
                                    <strong>
                                        {selectedPeer.displayName ??
                                            selectedPeer.username}
                                    </strong>
                                    {onlineIds.includes(selectedPeer.id) && (
                                        <span
                                            className="presence-dot"
                                            title="В сети"
                                        />
                                    )}
                                </span>
                                {onlineIds.includes(selectedPeer.id) && (
                                    <small className="chat-header-status">
                                        в сети
                                    </small>
                                )}
                            </div>

                            <div className="chat-header-trailing">
                                <div
                                    className="avatar chat-header-avatar"
                                    aria-hidden="true"
                                >
                                    {(selectedPeer.displayName ??
                                        selectedPeer.username)[0].toUpperCase()}
                                </div>
                                <button
                                    type="button"
                                    className="chat-more-button"
                                    aria-label="Действия с перепиской"
                                    title="Действия с перепиской"
                                    onClick={() =>
                                        openChatDeletion(selectedPeer.id)
                                    }
                                >
                                    ⋯
                                </button>
                            </div>
                        </header>

                        <div className="chat-scroll-region">
                            <div
                                className="message-list"
                                ref={messageListRef}
                                onScroll={handleMessageScroll}
                            >

                            {timeline.length === 0 && (
                                <p className="empty-chat">
                                    Начните переписку
                                </p>
                            )}

                            {timeline.map((item) => {
                                const isPending = item.status === 'pending';

                                const isOutgoing =
                                    isPending ||
                                    (
                                        item.status === 'confirmed' &&
                                        item.message.senderId === me.id
                                    );

                                const message = item.message;

                                const confirmedMessage =
                                    item.status === 'confirmed'
                                        ? item.message
                                        : null;

                                const reactions =
                                    confirmedMessage?.reactions ?? [];

                                const reactionCounts = [
                                    '❤️', '🔥', '💩', '🫡',
                                ].map(emoji => ({
                                    emoji,
                                    count: reactions.filter(
                                        item => item.emoji === emoji
                                    ).length,
                                    own: reactions.some(
                                        item =>
                                            item.emoji === emoji &&
                                            item.userId === me.id
                                    ),
                                })).filter(item => item.count > 0);

                                const isRead =
                                    item.status === 'confirmed' &&
                                    Boolean(item.message.readAt);

                                const key = isPending
                                    ? `pending:${message.clientMessageId}`
                                    : `confirmed:${item.message.id}`;

                                return (
                                    <div
                                        key={key}
                                        className={`message ${
                                            isOutgoing ? 'outgoing' : 'incoming'
                                        }${isPending ? ' queued' : ''}${confirmedMessage?.media?.kind === 'voice' ? ' voice-only' : ''}`}
                                        onTouchStart={event => {
                                            if (confirmedMessage) {
                                                beginMessageTouch(
                                                    confirmedMessage, event
                                                );
                                            }
                                        }}
                                        onTouchMove={moveMessageTouch}
                                        onTouchEnd={endMessageTouch}
                                        onTouchCancel={cancelMessageTouch}
                                        onDoubleClick={event => {
                                            const target = event.target;

                                            if (
                                                target instanceof Element &&
                                                target.closest(
                                                    'button, input, a, [role="slider"]'
                                                )
                                            ) {
                                                return;
                                            }

                                            if (
                                                confirmedMessage &&
                                                !confirmedMessage.deletedForAllAt &&
                                                !('ontouchstart' in window)
                                            ) {
                                                reactToMessage(
                                                    confirmedMessage.id,
                                                    ACKNOWLEDGED_REACTION
                                                );
                                            }
                                        }}
                                        onContextMenu={event => {
                                            if (confirmedMessage) {
                                                event.preventDefault();
                                                setReactionMenuMessageId(
                                                    confirmedMessage.id
                                                );
                                            }
                                        }}
                                    >
                                        {message.replyToMessageId && (
                                            <div className="message-quote">
                                                <strong>
                                                    {message.replyToSenderId === me.id
                                                        ? 'Вы'
                                                        : (selectedPeer.displayName ?? selectedPeer.username)}
                                                </strong>
                                                <span>
                                                    {message.replyToText ??
                                                        'Сообщение'}
                                                </span>
                                            </div>
                                        )}

                                        {confirmedMessage?.media ? (
                                            <MediaBubble
                                                media={confirmedMessage.media}
                                                galleryIds={galleryPhotoIds}
                                                onReact={() =>
                                                    setReactionMenuMessageId(
                                                        confirmedMessage.id
                                                    )
                                                }
                                            />
                                        ) : (
                                            <div className="message-text">
                                                {message.text}
                                            </div>
                                        )}

                                        <small>
                                            {item.status === 'pending'
                                                ? rejectedMessageIds.includes(
                                                    message.clientMessageId
                                                )
                                                    ? 'Не доставлено · нужна проверка'
                                                    : connected
                                                        ? 'Отправляем...'
                                                        : 'В очереди · ожидаем связь'
                                                : (
                                                    <>
                                                        {new Date(
                                                            message.createdAt
                                                        ).toLocaleTimeString(
                                                            'ru-RU',
                                                            {
                                                                hour: '2-digit',
                                                                minute: '2-digit',
                                                            }
                                                        )}

                                                        {isOutgoing && (
                                                            <span
                                                                className={
                                                                    `receipt-icon ${
                                                                        isRead
                                                                            ? 'is-read'
                                                                            : ''
                                                                    }`
                                                                }
                                                                title={
                                                                    isRead
                                                                        ? 'Прочитано'
                                                                        : 'Отправлено на сервер'
                                                                }
                                                            >
                                                                {isRead ? '✓✓' : '✓'}
                                                            </span>
                                                        )}
                                                    </>
                                                )}
                                        </small>

                                        {confirmedMessage &&
                                            reactionMenuMessageId ===
                                                confirmedMessage.id && (
                                            <div
                                                className="reaction-picker"
                                                onTouchStart={event => event.stopPropagation()}
                                                onTouchMove={event => event.stopPropagation()}
                                                onTouchEnd={event => event.stopPropagation()}
                                                onDoubleClick={event => event.stopPropagation()}
                                                role="group"
                                                aria-label="Выбрать реакцию"
                                            >
                                                {!confirmedMessage.deletedForAllAt &&
                                                    REACTION_CHOICES.map(emoji => (
                                                    <button
                                                        key={emoji}
                                                        type="button"
                                                        onClick={event => {
                                                            event.stopPropagation();
                                                            reactToMessage(
                                                                confirmedMessage.id,
                                                                emoji
                                                            );
                                                        }}
                                                    >
                                                        {emoji}
                                                    </button>
                                                ))}
                                                <button
                                                    type="button"
                                                    className="reaction-delete"
                                                    aria-label="Удалить сообщение"
                                                    onClick={event => {
                                                        event.stopPropagation();
                                                        openMessageDeletion(
                                                            confirmedMessage
                                                        );
                                                    }}
                                                >
                                                    Удалить
                                                </button>
                                            </div>
                                        )}

                                        {confirmedMessage &&
                                            reactionCounts.length > 0 && (
                                            <div
                                                className="message-reactions"
                                                onTouchStart={event => event.stopPropagation()}
                                                onTouchMove={event => event.stopPropagation()}
                                                onTouchEnd={event => event.stopPropagation()}
                                                onDoubleClick={event => event.stopPropagation()}
                                            >
                                                {reactionCounts.map(item => (
                                                    <button
                                                        key={item.emoji}
                                                        type="button"
                                                        className={
                                                            item.own
                                                                ? 'reaction-mine'
                                                                : ''
                                                        }
                                                        onClick={() =>
                                                            reactToMessage(
                                                                confirmedMessage.id,
                                                                item.emoji
                                                            )
                                                        }
                                                        title="Реакция"
                                                    >
                                                        {item.emoji}
                                                        <span>{item.count}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            
                        </div>

                            {newMessageAtBottom?.peerId ===
                                selectedPeerId && (
                                <button
                                    type="button"
                                    className="incoming-bottom-hint"
                                    onClick={() =>
                                        scrollToChatBottom('smooth')
                                    }
                                >
                                    <span className="incoming-bottom-title">
                                        <svg
                                            width="18"
                                            height="18"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            aria-hidden="true"
                                        >
                                            <path d="M12 5v14m-7-7 7 7 7-7" />
                                        </svg>
                                        Новое сообщение
                                    </span>
                                    <span className="incoming-bottom-preview">
                                        {newMessageAtBottom.text}
                                    </span>
                                </button>
                            )}

                        </div>

                        {error && (
                            <div className="chat-error">{error}</div>
                        )}

                        {replyTo && (
                            <div className="reply-preview">
                                <div className="reply-preview-content">
                                    <strong>
                                        Ответ на сообщение · {
                                            replyTo.senderId === me.id
                                                ? 'Вы'
                                                : selectedPeer.username
                                        }
                                    </strong>
                                    <span>{replyTo.text}</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setReplyTo(null)}
                                    aria-label="Отменить ответ"
                                >
                                    ×
                                </button>
                            </div>
                        )}

                        {pendingMedia && (
                            <div className="media-retry">
                                <span>
                                    Вложений в очереди: {
                                        queuedMedia.filter(
                                            item =>
                                                item.userId === me.id &&
                                                item.peerId === selectedPeerId
                                        ).length
                                    }
                                </span>
                                <button
                                    type="button"
                                    disabled={!connected || uploadingMedia}
                                    onClick={() => void flushQueuedMedia()}
                                >
                                    Повторить
                                </button>
                                <button
                                    type="button"
                                    disabled={uploadingMedia}
                                    onClick={() => void discardPendingMedia()}
                                >
                                    Удалить первое
                                </button>
                            </div>
                        )}

                        {scheduledMessages
                            .filter(item =>
                                item.recipientId === selectedPeerId
                            ).length > 0 && (
                            <div className="scheduled-list">
                                <strong>Запланированные сообщения</strong>

                                {scheduledMessages
                                    .filter(item =>
                                        item.recipientId === selectedPeerId
                                    )
                                    .map(item => (
                                        <div
                                            className="scheduled-item"
                                            key={item.id}
                                        >
                                            <div>
                                                <span>
                                                    {item.text}
                                                </span>
                                                <small>
                                                    {new Date(
                                                        item.scheduledAt
                                                    ).toLocaleString('ru-RU', {
                                                        day: '2-digit',
                                                        month: '2-digit',
                                                        hour: '2-digit',
                                                        minute: '2-digit',
                                                    })}
                                                </small>
                                            </div>

                                            <button
                                                type="button"
                                                disabled={
                                                    cancelingScheduleId ===
                                                    item.id
                                                }
                                                onClick={() =>
                                                    void handleCancelScheduled(
                                                        item.id
                                                    )
                                                }
                                            >
                                                Отменить
                                            </button>
                                        </div>
                                    ))}
                            </div>
                        )}

                        <form
                            ref={composerRef}
                            className={
                                recordingVoice
                                    ? 'composer is-voice-recording'
                                    : 'composer'
                            }
                            onSubmit={handleSend}
                            onPointerMove={moveVoicePointer}
                            onPointerUp={endVoicePointer}
                            onPointerCancel={cancelVoicePointer}
                        >
                            {voiceGestureActive &&
                                (recordingVoice ||
                                    voiceStartPendingRef.current) && (
                                <div
                                    className="voice-drag-mic"
                                    aria-hidden="true"
                                >
                                    <svg
                                        viewBox="0 0 24 24"
                                        width="26"
                                        height="26"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <rect
                                            x="9"
                                            y="2"
                                            width="6"
                                            height="13"
                                            rx="3"
                                        />
                                        <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
                                    </svg>
                                </div>
                            )}
                            <input
                                ref={galleryInputRef}
                                type="file"
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={event => {
                                    const file =
                                        event.currentTarget.files?.[0];
                                    event.currentTarget.value = '';
                                    void choosePhoto(file);
                                }}
                            />

                            <div className="composer-attach">
                                <button
                                    type="button"
                                    className="composer-plus"
                                    aria-label="Прикрепить фото"
                                    disabled={
                                        uploadingMedia ||
                                        recordingVoice
                                    }
                                    onClick={() =>
                                        galleryInputRef.current?.click()
                                    }
                                >
                                    <svg
                                        className="composer-action-icon"
                                        xmlns="http://www.w3.org/2000/svg"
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
                                        <path d="M12 5v14M5 12h14" />
                                    </svg>
                                </button>

                            </div>

                            <div className="composer-field">
                            {recordingVoice && voiceStreamRef.current ? (
                                <VoiceRecordingBar
                                    stream={voiceStreamRef.current}
                                    gesture={
                                        voiceLocked
                                            ? 'locked'
                                            : voiceGestureHint
                                    }
                                    hint={
                                        voiceLocked
                                            ? 'Запись закреплена'
                                            : voiceGestureHint === 'lock'
                                                ? '↑ Отпустите для фиксации'
                                                : voiceGestureHint === 'cancel'
                                                    ? '← Отпустите для отмены'
                                                    : '↑ Закрепить · ← Отменить'
                                    }
                                />
                            ) : (
                                <textarea
                                    ref={composerInputRef}
                                    value={draft}
                                    onChange={(event) =>
                                        setDraft(event.target.value)
                                    }
                                    placeholder="Сообщение"
                                    aria-label="Текст сообщения"
                                    rows={1}
                                    enterKeyHint="enter"
                                    maxLength={2000}
                                />
                            )}

                            {recordingVoice ? (
                                <div className="composer-record-actions">
                                    <button
                                        type="button"
                                        className="composer-cancel"
                                        aria-label="Отменить голосовое сообщение"
                                        title="Удалить запись"
                                        onClick={() =>
                                            stopVoiceRecording(true)
                                        }
                                    >
                                        <svg
                                            viewBox="0 0 24 24"
                                            width="21"
                                            height="21"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="1.9"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            aria-hidden="true"
                                        >
                                            <path d="M4 7h16M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5" />
                                        </svg>
                                    </button>

                                    <button
                                        type="button"
                                        className="composer-main-action"
                                        aria-label="Отправить голосовое сообщение"
                                        title="Отправить запись"
                                        onClick={() =>
                                            stopVoiceRecording(false)
                                        }
                                    >
                                        <svg
                                            viewBox="0 0 24 24"
                                            width="22"
                                            height="22"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            aria-hidden="true"
                                        >
                                            <path d="m21 3-9.5 18-2.7-7.8L1 10.5 21 3ZM8.8 13.2 21 3" />
                                        </svg>
                                    </button>
                                </div>
                            ) : draft.trim() ? (
                                <HoldToSendButton
                                    disabled={uploadingMedia}
                                    canSchedule={!replyTo}
                                    onSchedule={() => {
                                        composerInputRef.current?.blur();
                                        setScheduledDialogOpen(true);
                                    }}
                                />
                            ) : (
                                <button
                                    type="button"
                                    className="composer-main-action"
                                    aria-label="Записать голосовое сообщение"
                                    title="Нажмите или удерживайте для записи"
                                    disabled={uploadingMedia}
                                    onPointerDown={beginVoicePointer}
                                    onContextMenu={event =>
                                        event.preventDefault()
                                    }
                                    onClick={event => {
                                        // Ignore the synthetic click following
                                        // a touch/pencil gesture.
                                        if (
                                            event.detail > 0 &&
                                            Date.now() -
                                                lastVoiceTouchAtRef.current <
                                                1000
                                        ) {
                                            return;
                                        }

                                        void startVoiceRecording();
                                    }}
                                >
                                    <svg
                                        className="composer-action-icon"
                                        xmlns="http://www.w3.org/2000/svg"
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
                                        <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2" /><path d="M12 19v3M8 22h8" />
                                    </svg>
                                </button>
                            )}
                            </div>
                        </form>

                            {showJumpToBottom &&
                                newMessageAtBottom?.peerId !==
                                    selectedPeerId && (
                                <button
                                    type="button"
                                    className="jump-to-bottom"
                                    aria-label="К последним сообщениям"
                                    title="К последним сообщениям"
                                    onClick={() =>
                                        scrollToChatBottom('smooth')
                                    }
                                >
                                    ↓
                                </button>
                            )}
                    </>
                ) : (
                    <div className="no-chat">
                        Выберите собеседника
                    </div>
                )}
            </section>

            {scheduledDialogOpen &&
                selectedPeerId !== null &&
                draft.trim() && (
                <ScheduledSendDialog
                    text={draft.trim()}
                    onClose={() => setScheduledDialogOpen(false)}
                    onSchedule={handleScheduleMessage}
                />
            )}

            {deletionTarget && (
                <DeleteActionSheet
                    kind={deletionTarget.kind}
                    allowDeleteForAll={
                        deletionTarget.kind === 'message' &&
                        deletionTarget.isAuthor &&
                        !deletionTarget.recalled
                    }
                    busy={deletionBusy}
                    error={deletionError}
                    onChoose={choice => {
                        void performDeletion(choice);
                    }}
                    onClose={() => {
                        if (deletionBusy) return;
                        setDeletionTarget(null);
                        setDeletionError('');
                    }}
                />
            )}

            {toast && (
                <button
                    type="button"
                    className="incoming-toast"
                    onClick={() => {
                        setSettingsOpen(false);
                        selectPeer(toast.peerId);
                        setToast(null);
                    }}
                >
                    <strong>{toast.name}</strong>
                    <span>{toast.text}</span>
                </button>
            )}
        </main>
    );
}

export default App;
