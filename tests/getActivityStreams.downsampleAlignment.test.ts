import { describe, expect, it, vi, beforeEach } from 'vitest';
import { computeDownsampleIndices, getActivityStreamsTool } from '../src/tools/getActivityStreams.js';
import { stravaApi } from '../src/stravaClient.js';

function createMockStream(type: string, data: any[]) {
    return {
        type,
        data,
        series_type: 'time' as const,
        original_size: data.length,
        resolution: 'high' as const
    };
}

// 1000 points. `time` holds the index and `heartrate` holds 1000 + the index, so a sample taken
// at the same moment in both streams satisfies heartrate - time === 1000. The spike at index
// 500 makes the two streams pick different samples when each one is downsampled on its own.
const time = Array.from({ length: 1000 }, (_, i) => i);
const heartrate = time.map(i => 1000 + i);
heartrate[500] = 5000;

function expectedHeartrate(second: number): number {
    return second === 500 ? 5000 : 1000 + second;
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

describe('downsampling keeps the streams of one activity aligned (#93)', () => {
    it('samples every stream at the same indices', async () => {
        vi.spyOn(stravaApi, 'get').mockResolvedValue({
            data: [createMockStream('time', time), createMockStream('heartrate', heartrate)]
        } as any);

        const result = await getActivityStreamsTool.execute({ id: 1, types: ['time', 'heartrate'], max_points: 100, page: 1, points_per_page: 100 });
        const payload = JSON.parse(result.content[0]!.text);
        const seconds = payload.data.time as number[];
        const beats = payload.data.heartrate as number[];

        expect(beats.length).toBe(seconds.length);
        for (let i = 0; i < seconds.length; i++) {
            expect(beats[i]).toBe(expectedHeartrate(seconds[i]!));
        }
    });

    it('keeps the first and the last point of the activity', async () => {
        vi.spyOn(stravaApi, 'get').mockResolvedValue({
            data: [createMockStream('time', time), createMockStream('heartrate', heartrate)]
        } as any);

        const result = await getActivityStreamsTool.execute({ id: 1, types: ['time', 'heartrate'], max_points: 100, page: 1, points_per_page: 100 });
        const payload = JSON.parse(result.content[0]!.text);
        const seconds = payload.data.time as number[];
        const beats = payload.data.heartrate as number[];

        expect(seconds[0]).toBe(0);
        expect(seconds[seconds.length - 1]).toBe(999);
        expect(beats[beats.length - 1]).toBe(1999);
    });

    it('keeps a peak that falls between two samples, in every stream', async () => {
        vi.spyOn(stravaApi, 'get').mockResolvedValue({
            data: [createMockStream('time', time), createMockStream('heartrate', heartrate)]
        } as any);

        const result = await getActivityStreamsTool.execute({ id: 1, types: ['time', 'heartrate'], max_points: 100, page: 1, points_per_page: 100 });
        const payload = JSON.parse(result.content[0]!.text);
        const seconds = payload.data.time as number[];
        const beats = payload.data.heartrate as number[];

        expect(beats).toContain(5000);
        expect(seconds).toContain(500);
    });

    it('returns at most max_points indices, from the first second to the last', () => {
        const indices = computeDownsampleIndices([
            createMockStream('time', time),
            createMockStream('heartrate', heartrate)
        ], 100);

        expect(indices.length).toBeLessThanOrEqual(100);
        expect(indices[0]).toBe(0);
        expect(indices[indices.length - 1]).toBe(999);
        expect(indices).toEqual([...indices].sort((a, b) => a - b));
        expect(new Set(indices).size).toBe(indices.length);
    });
});
