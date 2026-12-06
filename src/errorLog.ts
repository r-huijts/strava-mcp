import axios from 'axios';

/**
 * Describes an error for the log without its request details.
 *
 * An Axios error carries the full request: the Authorization header with the
 * access token, and for token requests a body with the client secret and the
 * refresh token. Users often paste their logs into public issues, so only the
 * method, the path, the status and Strava's message are kept.
 */
export function describeError(error: unknown): string {
    if (axios.isAxiosError(error)) {
        const method = error.config?.method?.toUpperCase() ?? 'REQUEST';
        const path = stripQuery(error.config?.url);
        const status = error.response?.status ?? error.code ?? 'no response';
        const data = error.response?.data as { message?: unknown } | undefined;
        const message = typeof data?.message === 'string' ? data.message : error.message;
        return `${method} ${path} failed (${status}): ${message}`;
    }
    if (error instanceof Error) {
        return error.stack ?? `${error.name}: ${error.message}`;
    }
    if (typeof error === 'string') {
        return error;
    }
    return `Non-error value of type ${typeof error}`;
}

function stripQuery(url: string | undefined): string {
    if (!url) return '(unknown URL)';
    const queryStart = url.indexOf('?');
    return queryStart === -1 ? url : url.slice(0, queryStart);
}
