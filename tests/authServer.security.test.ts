import http from 'node:http';
import os from 'node:os';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory config, so the tests never touch the real config file.
const store = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));

vi.mock('../src/config.js', () => ({
    loadConfig: vi.fn(async () => ({ ...store.config })),
    saveConfig: vi.fn(async (update: Record<string, unknown>) => {
        store.config = { ...store.config, ...update };
    }),
    saveClientCredentials: vi.fn(async (clientId: string, clientSecret: string) => {
        store.config = { ...store.config, clientId, clientSecret };
    }),
    clearClientCredentials: vi.fn(async () => {
        store.config = {};
    }),
    hasClientCredentials: (config: Record<string, unknown>) =>
        Boolean(config.clientId && config.clientSecret),
}));

vi.mock('axios', async (importOriginal) => {
    const actual = await importOriginal<typeof import('axios')>();
    const post = vi.fn(async () => ({
        data: {
            access_token: 'new-access',
            refresh_token: 'new-refresh',
            expires_at: 2_000_000_000,
            athlete: { firstname: 'Test', lastname: 'Athlete' },
        },
    }));
    return { ...actual, default: { ...actual.default, post }, post };
});

import axios from 'axios';
import * as config from '../src/config.js';
import { startAuthServer, getAuthPort, type AuthResult } from '../src/auth/server.js';

const PORT = getAuthPort();

interface Reply {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
}

function request(
    path: string,
    options: { method?: string; host?: string; address?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Reply> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: options.address ?? '127.0.0.1',
                port: PORT,
                path,
                method: options.method ?? 'GET',
                headers: { Host: options.host ?? `localhost:${PORT}`, ...options.headers },
            },
            (res) => {
                let body = '';
                res.on('data', (chunk) => { body += chunk; });
                res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
            },
        );
        req.on('error', reject);
        if (options.body) req.write(options.body);
        req.end();
    });
}

function postForm(fields: Record<string, string>, headers: Record<string, string> = {}): Promise<Reply> {
    return request('/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body: new URLSearchParams(fields).toString(),
    });
}

function csrfTokenFrom(html: string): string {
    const match = html.match(/name="csrfToken" value="([0-9a-f]+)"/);
    if (!match) throw new Error('No CSRF token in setup page');
    return match[1]!;
}

describe('local OAuth server', () => {
    let flow: Promise<AuthResult>;
    let csrfToken: string;

    beforeAll(async () => {
        store.config = {};
        flow = startAuthServer();
        // Wait until the server accepts connections.
        for (let i = 0; i < 50; i++) {
            try {
                const page = await request('/setup');
                csrfToken = csrfTokenFrom(page.body);
                return;
            } catch {
                await new Promise((r) => setTimeout(r, 20));
            }
        }
        throw new Error('Auth server did not start');
    });

    beforeEach(() => {
        vi.mocked(config.saveClientCredentials).mockClear();
        vi.mocked(config.clearClientCredentials).mockClear();
        vi.mocked(axios.post).mockClear();
    });

    afterAll(async () => {
        await flow;
        // finish() closes the server after one second.
        await new Promise((r) => setTimeout(r, 1100));
    });

    it('listens on the loopback interface only', async () => {
        const external = Object.values(os.networkInterfaces())
            .flat()
            .find((info) => info && info.family === 'IPv4' && !info.internal);
        if (!external) return; // No other interface on this machine to test against.
        await expect(request('/setup', { address: external.address })).rejects.toThrow();
    });

    it('refuses requests for another host name', async () => {
        const reply = await request('/setup', { host: `attacker.example:${PORT}` });
        expect(reply.status).toBe(403);
    });

    it('refuses the setup form without the session token', async () => {
        const reply = await postForm({ clientId: '1', clientSecret: 'attacker-secret' });
        expect(reply.status).toBe(403);
        expect(config.saveClientCredentials).not.toHaveBeenCalled();
    });

    it('refuses the setup form from another origin', async () => {
        const reply = await postForm(
            { csrfToken, clientId: '1', clientSecret: 'attacker-secret' },
            { Origin: 'https://attacker.example' },
        );
        expect(reply.status).toBe(403);
        expect(config.saveClientCredentials).not.toHaveBeenCalled();
    });

    it('does not clear the credentials on a reset link without the session token', async () => {
        store.config = { clientId: '123', clientSecret: 'secret' };
        await request('/setup?reset=true');
        await request('/setup?reset=true&token=wrong');
        expect(config.clearClientCredentials).not.toHaveBeenCalled();
    });

    it('clears the credentials on a reset link with the session token', async () => {
        store.config = { clientId: '123', clientSecret: 'secret' };
        await request(`/setup?reset=true&token=${csrfToken}`);
        expect(config.clearClientCredentials).toHaveBeenCalledOnce();
    });

    it('ignores a callback with a wrong or missing state', async () => {
        store.config = { clientId: '123', clientSecret: 'secret' };
        for (const query of ['code=attacker-code', 'code=attacker-code&state=wrong', 'error=access_denied&state=wrong']) {
            const reply = await request(`/callback?${query}`);
            expect(reply.status).toBe(400);
        }
        expect(axios.post).not.toHaveBeenCalled();
        expect(config.clearClientCredentials).not.toHaveBeenCalled();
    });

    it('completes the flow with the session token and the matching state', async () => {
        store.config = {};
        const reply = await postForm(
            { csrfToken, clientId: '123', clientSecret: 'secret' },
            { Origin: `http://localhost:${PORT}` },
        );
        expect(reply.status).toBe(302);
        expect(config.saveClientCredentials).toHaveBeenCalledWith('123', 'secret');

        const authorizeUrl = new URL(reply.headers.location!);
        expect(authorizeUrl.origin).toBe('https://www.strava.com');
        const state = authorizeUrl.searchParams.get('state');
        expect(state).toMatch(/^[0-9a-f]{64}$/);

        const callback = await request(`/callback?code=real-code&state=${state}`);
        expect(callback.status).toBe(200);
        expect(axios.post).toHaveBeenCalledOnce();
        await expect(flow).resolves.toMatchObject({ success: true });
    });
});
