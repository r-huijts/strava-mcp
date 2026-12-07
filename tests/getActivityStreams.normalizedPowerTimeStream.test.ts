import { describe, expect, it, vi, beforeEach } from 'vitest';
import { getActivityStreamsTool } from '../src/tools/getActivityStreams.js';
import { stravaApi } from '../src/stravaClient.js';

function createMockStream(type: string, data: any[]) {
    return {
        type,
        data,
        series_type: 'time' as const,
        original_size: data.length,
        resolution: 'low' as const
    };
}

const time = Array.from({ length: 600 }, (_, i) => i);
const watts = time.map(i => Math.round(200 + 150 * Math.sin(i / 17)));

function mockStreams(streams: any[]) {
    return vi.spyOn(stravaApi, 'get').mockResolvedValue({ data: streams } as any);
}

beforeEach(() => {
    process.env.STRAVA_ACCESS_TOKEN = 'test-token';
    stravaApi.defaults = {
        headers: {
            common: {}
        }
    } as any;
    vi.restoreAllMocks();
});

describe('the time stream behind normalized power (#99 point 4)', () => {
    it('asks Strava for the time stream when the caller asked only for watts', async () => {
        const spy = mockStreams([createMockStream('time', time), createMockStream('watts', watts)]);
        await getActivityStreamsTool.execute({ id: 1, types: ['watts'], summary_only: true });
        expect(spy.mock.calls[0]![0]).toContain('/streams/watts,time');
    });

    it('does not ask for the time stream twice when the caller asked for it', async () => {
        const spy = mockStreams([createMockStream('time', time), createMockStream('watts', watts)]);
        await getActivityStreamsTool.execute({ id: 1, types: ['time', 'watts'], summary_only: true });
        expect(spy.mock.calls[0]![0]).toContain('/streams/time,watts');
    });

    it('reports normalized power but leaves the time stream out of the response', async () => {
        mockStreams([createMockStream('time', time), createMockStream('watts', watts)]);
        const result = await getActivityStreamsTool.execute({ id: 1, types: ['watts'], page: 1, points_per_page: 100 });
        const payload = JSON.parse(result.content[0]!.text);
        expect(payload.metadata.available_types).toEqual(['watts']);
        expect(payload.data.time).toBeUndefined();
        expect(payload.data.watts.length).toBe(100);
    });

    it('leaves the time stream out of the summary statistics', async () => {
        mockStreams([createMockStream('time', time), createMockStream('watts', watts)]);
        const result = await getActivityStreamsTool.execute({ id: 1, types: ['watts'], summary_only: true });
        const payload = JSON.parse(result.content[0]!.text);
        expect(Object.keys(payload.statistics)).toEqual(['watts']);
        expect(payload.statistics.watts.normalized_power).toBeGreaterThan(0);
    });

    it('keeps the time statistics when the caller asked for the time stream', async () => {
        mockStreams([createMockStream('time', time), createMockStream('watts', watts)]);
        const result = await getActivityStreamsTool.execute({ id: 1, types: ['time', 'watts'], summary_only: true });
        const payload = JSON.parse(result.content[0]!.text);
        expect(Object.keys(payload.statistics).sort()).toEqual(['time', 'watts']);
    });

    it('returns the time stream when it was part of the request', async () => {
        mockStreams([createMockStream('time', time), createMockStream('watts', watts)]);
        const result = await getActivityStreamsTool.execute({ id: 1, types: ['time', 'watts'], page: 1, points_per_page: 100 });
        const payload = JSON.parse(result.content[0]!.text);
        expect(payload.metadata.available_types).toEqual(['time', 'watts']);
        expect(payload.data.time.length).toBe(100);
    });

    it('says so when the activity has none of the requested streams', async () => {
        // Strava returns the time stream that was added for the calculation and nothing else,
        // because the activity records no power.
        mockStreams([createMockStream('time', time)]);
        const result = await getActivityStreamsTool.execute({ id: 1, types: ['watts'], summary_only: true });
        expect(result.isError).toBe(true);
        expect(result.content[0]!.text).toContain('No watts streams were returned for this activity');
    });
});
