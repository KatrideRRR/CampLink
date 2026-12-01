import nodemailer from 'nodemailer';

function smtpConfiguration() {
    const host = process.env.CAMPLINK_SMTP_HOST?.trim();
    const user = process.env.CAMPLINK_SMTP_USER?.trim();
    const pass = process.env.CAMPLINK_SMTP_PASSWORD;
    const port = Number(
        process.env.CAMPLINK_SMTP_PORT || 465
    );

    if (
        !host || !user || !pass ||
        !Number.isInteger(port) ||
        port < 1 || port > 65535
    ) {
        return null;
    }

    return {
        host,
        port,
        user,
        pass,
        from: process.env.CAMPLINK_SMTP_FROM || user,
    };
}

export function hasPasswordResetEmailConfiguration() {
    return smtpConfiguration() !== null;
}

export async function sendPasswordResetEmail({
    email,
    code,
}) {
    const config = smtpConfiguration();

    if (!config) {
        throw new Error('SMTP not configured');
    }

    const transport = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        requireTLS: config.port !== 465,
        auth: {
            user: config.user,
            pass: config.pass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
    });

    try {
        await transport.sendMail({
            from: config.from,
            to: email,
            subject: 'CampLink — восстановление пароля',
            text:
                `Код восстановления CampLink: ${code}\n\n` +
                'Код действителен 10 минут.\n' +
                'Никому не сообщайте этот код.\n\n' +
                'Если вы не запрашивали сброс пароля, ' +
                'просто проигнорируйте письмо.',
        });
    } finally {
        transport.close();
    }
}
