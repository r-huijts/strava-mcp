import { describe, expect, it, vi, beforeEach } from 'vitest';
import { getActivityStreamsTool, isNormalizedPowerEstimated } from '../src/tools/getActivityStreams.js';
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

async function summaryStatistics(streams: any[]) {
    vi.spyOn(stravaApi, 'get').mockResolvedValue({ data: streams } as any);
    const result = await getActivityStreamsTool.execute({ id: 123, summary_only: true });
    return JSON.parse(result.content[0].text).statistics;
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

describe('normalized power estimate flag (#99 point 3)', () => {
    it('marks a one-second stream as measured, not estimated', async () => {
        const time = Array.from({ length: 600 }, (_, i) => i);
        const watts = time.map(i => Math.round(200 + 150 * Math.sin(i / 17)));
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(253);
        expect(statistics.watts.normalized_power_estimated).toBe(false);
    });

    it('marks a stream spaced like the low resolution as estimated', async () => {
        // One point every 54 s, which is what `low` resolution does: the 30-second window is
        // built from interpolation between recorded points, so the value is an estimate.
        const time = Array.from({ length: 101 }, (_, i) => i * 54);
        const watts = new Array(101).fill(200);
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(200);
        expect(statistics.watts.normalized_power_estimated).toBe(true);
    });

    it('leaves both fields out when there is no time stream to measure with', async () => {
        const watts = new Array(600).fill(200);
        const statistics = await summaryStatistics([createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBeUndefined();
        expect(statistics.watts.normalized_power_estimated).toBeUndefined();
    });

    it('puts the boundary at five seconds of median spacing', () => {
        expect(isNormalizedPowerEstimated([0, 1, 2])).toBe(false);
        expect(isNormalizedPowerEstimated(Array.from({ length: 20 }, (_, i) => i * 5))).toBe(false);
        expect(isNormalizedPowerEstimated(Array.from({ length: 20 }, (_, i) => i * 6))).toBe(true);
        expect(isNormalizedPowerEstimated([])).toBe(false);
        expect(isNormalizedPowerEstimated(undefined)).toBe(false);
    });
});
