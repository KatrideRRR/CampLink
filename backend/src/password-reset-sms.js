// Configurable HTTPS SMS gateway adapter.
// Expected gateway JSON: { to: "+...", text: "..." }.

export function hasSmsGatewayConfiguration() {
    try {
        const url = new URL(
            process.env.CAMPLINK_SMS_GATEWAY_URL ?? ''
        );

        return (
            url.protocol === 'https:' &&
            Boolean(process.env.CAMPLINK_SMS_GATEWAY_TOKEN)
        );
    } catch {
        return false;
    }
}

export async function sendPasswordResetSms({
    phone,
    code,
}) {
    if (!hasSmsGatewayConfiguration()) {
        throw new Error('SMS gateway unavailable');
    }

    const response = await fetch(
        process.env.CAMPLINK_SMS_GATEWAY_URL,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization:
                    `Bearer ${process.env.CAMPLINK_SMS_GATEWAY_TOKEN}`,
            },
            body: JSON.stringify({
                to: phone,
                text:
                    `CampLink: код ${code}. ` +
                    'Срок 10 мин. Никому не сообщайте.',
            }),
            signal: AbortSignal.timeout(10000),
        }
    );

    if (!response.ok) {
        throw new Error('SMS gateway rejected request');
    }
}
