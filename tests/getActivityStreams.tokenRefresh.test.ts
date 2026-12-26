import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

// The token refresh reads credentials and writes new tokens to the user's config file;
// keep both in memory so the test never touches disk.
vi.mock('../src/config.js', () => ({
    loadConfig: vi.fn(async () => ({
        clientId: 'client-id',
        clientSecret: 'client-secret',
        refreshToken: 'old-refresh-token',
    })),
    updateTokens: vi.fn(async (accessToken: string, refreshToken: string) => {
        process.env.STRAVA_ACCESS_TOKEN = accessToken;
        process.env.STRAVA_REFRESH_TOKEN = refreshToken;
    }),
}));

import { getActivityStreamsTool } from '../src/tools/getActivityStreams.js';
import { stravaApi } from '../src/stravaClient.js';

const STREAMS = [
    { type: 'distance', data: [0, 10, 20], series_type: 'distance', original_size: 3, resolution: 'low' },
];

const originalAdapter = stravaApi.defaults.adapter;
const originalAuthorization = stravaApi.defaults.headers.common['Authorization'];

let requests: { url: string; authorization: string }[];
let refreshSpy: ReturnType<typeof vi.spyOn>;

// Answers the stream requests in order without a network. Any request after the last
// listed reply gets the last one again, so an endless retry shows up in `requests`.
function stubStrava(...replies: { status: number; data: unknown }[]) {
    stravaApi.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
        requests.push({ url: String(config.url), authorization: String(config.headers.Authorization) });
        if (requests.length > 5) throw new Error('too many requests');
        const reply = replies[Math.min(requests.length, replies.length) - 1]!;
        const response = { ...reply, statusText: '', headers: {}, config };
        if (reply.status >= 400) {
            throw new AxiosError(`Request failed with status code ${reply.status}`, 'ERR_BAD_REQUEST', config, null, response);
        }
        return response;
    };
}

function fetchDistance() {
    return getActivityStreamsTool.execute({
        id: '123', types: ['distance'], page: 1, points_per_page: 100, format: 'compact', summary_only: false,
    });
}

const unauthorized = { status: 401, data: { message: 'Authorization Error' } };

describe('get-activity-streams token refresh', () => {
    beforeEach(() => {
        requests = [];
        vi.stubEnv('STRAVA_ACCESS_TOKEN', 'expired-token');
        vi.stubEnv('STRAVA_REFRESH_TOKEN', 'old-refresh-token');
        vi.spyOn(console, 'error').mockImplementation(() => {});
        refreshSpy = vi.spyOn(axios, 'post').mockResolvedValue({
            data: { access_token: 'fresh-token', refresh_token: 'new-refresh-token', expires_at: 9999999999 },
        });
    });

    afterEach(() => {
        stravaApi.defaults.adapter = originalAdapter;
        stravaApi.defaults.headers.common['Authorization'] = originalAuthorization;
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it('refreshes the token on a 401 and repeats the same request with the new token', async () => {
        stubStrava(unauthorized, { status: 200, data: STREAMS });

        const result = await fetchDistance();

        expect(result.isError).toBeUndefined();
        expect(JSON.parse(result.content[0]!.text).data.distance).toEqual([0, 10, 20]);
        expect(refreshSpy).toHaveBeenCalledTimes(1);
        expect(requests.map(r => r.authorization)).toEqual(['Bearer expired-token', 'Bearer fresh-token']);
        expect(requests[1]!.url).toBe(requests[0]!.url);
    });

    it('stops after one retry when the new token is rejected too', async () => {
        stubStrava(unauthorized);

        const result = await fetchDistance();

        expect(result.isError).toBe(true);
        expect(result.content[0]!.text).toContain('❌ Failed to fetch activity streams (401): Authorization Error');
        expect(refreshSpy).toHaveBeenCalledTimes(1);
        expect(requests).toHaveLength(2);
    });

    it('reports the error of the retry, not the 401 that was already fixed', async () => {
        stubStrava(unauthorized, { status: 404, data: { message: 'Record Not Found' } });

        const result = await fetchDistance();

        expect(result.isError).toBe(true);
        expect(result.content[0]!.text).toContain('❌ Failed to fetch activity streams (404): Record Not Found');
        expect(requests).toHaveLength(2);
    });

    it('reports the 401 without a retry when the refresh fails', async () => {
        refreshSpy.mockRejectedValue(new Error('refresh rejected'));
        stubStrava(unauthorized);

        const result = await fetchDistance();

        expect(result.isError).toBe(true);
        expect(result.content[0]!.text).toContain('❌ Failed to fetch activity streams (401): Authorization Error');
        expect(refreshSpy).toHaveBeenCalledTimes(1);
        expect(requests).toHaveLength(1);
    });

    it.each([402, 403, 404, 429, 500])('does not refresh or retry on a %i', async (status) => {
        stubStrava({ status, data: { message: 'Some Strava error' } });

        const result = await fetchDistance();

        expect(result.isError).toBe(true);
        expect(result.content[0]!.text).toContain(`❌ Failed to fetch activity streams (${status}): Some Strava error`);
        expect(refreshSpy).not.toHaveBeenCalled();
        expect(requests).toHaveLength(1);
    });
});
