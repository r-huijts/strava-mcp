import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';
import { describeError } from '../src/errorLog.js';

describe('describeError', () => {
    it('leaves tokens and secrets of a failed request out of the log', () => {
        const config = {
            method: 'post',
            url: 'https://www.strava.com/oauth/token?client_secret=query-secret',
            headers: new AxiosHeaders({ Authorization: 'Bearer access-token-123' }),
            data: JSON.stringify({ client_secret: 'body-secret', refresh_token: 'refresh-456' }),
        };
        const error = new AxiosError('Request failed with status code 400', 'ERR_BAD_REQUEST', config, {}, {
            status: 400,
            statusText: 'Bad Request',
            headers: {},
            config,
            data: { message: 'Bad Request', errors: [] },
        });

        const text = describeError(error);

        expect(text).toBe('POST https://www.strava.com/oauth/token failed (400): Bad Request');
        for (const secret of ['access-token-123', 'query-secret', 'body-secret', 'refresh-456']) {
            expect(text).not.toContain(secret);
        }
    });

    it('describes a request that got no response', () => {
        const config = { method: 'get', url: '/athlete', headers: new AxiosHeaders() };
        const error = new AxiosError('timeout', 'ECONNABORTED', config);
        expect(describeError(error)).toBe('GET /athlete failed (ECONNABORTED): timeout');
    });

    it('keeps the message of other errors', () => {
        expect(describeError(new Error('disk full'))).toContain('disk full');
        expect(describeError('plain text')).toBe('plain text');
        expect(describeError({ secret: 'x' })).toBe('Non-error value of type object');
    });
});
