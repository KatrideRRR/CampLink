export type ChatViewportMetrics = {
    visibleHeight: number;
    expandedHeight: number;
    nativeKeyboardHeight: number;
    keyboardSettled: boolean;
};

export function resolveChatViewportHeight({
    visibleHeight,
    expandedHeight,
    nativeKeyboardHeight,
    keyboardSettled,
}: ChatViewportMetrics): number {
    // Track the real viewport throughout the keyboard animation.
    if (!keyboardSettled || nativeKeyboardHeight <= 0) {
        return visibleHeight;
    }

    // Some WKWebView versions do not resize VisualViewport
    // correctly. Apply the native fallback only after DidShow.
    const fallbackHeight = Math.max(
        200,
        expandedHeight - nativeKeyboardHeight
    );

    return Math.min(visibleHeight, fallbackHeight);
}
