import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
    calculateNormalizedPower,
    getActivityStreamsTool,
    pauseGapLimit,
    resampleSegmentTo1Hz,
    splitAtPauses
} from '../src/tools/getActivityStreams.js';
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

describe('normalized power window (#94)', () => {
    it('keeps the value a one-second stream already produced', async () => {
        // 600 s at one sample per second. The 30-second window and the old 30-point
        // window are the same here, so this value must not move.
        const time = Array.from({ length: 600 }, (_, i) => i);
        const watts = time.map(i => Math.round(200 + 150 * Math.sin(i / 17)));
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(253);
    });

    it('measures 30 seconds on a stream with two points per second', async () => {
        const time = Array.from({ length: 400 }, (_, i) => i * 0.5);
        const watts = new Array(400).fill(200);
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(200);
    });

    it('does not stretch the window on a stream with one point every four seconds', async () => {
        // 60 s at 100 W, then 60 s at 300 W, one point every 4 s. A 30-point window covers
        // the whole activity and returns 197; a 30-second window returns 241.
        const time = Array.from({ length: 31 }, (_, i) => i * 4);
        const watts = time.map((_, i) => (i <= 15 ? 100 : 300));
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(241);
    });

    it('leaves the seconds inside a pause out of the window instead of counting them as zero', async () => {
        // 120 s at 250 W, a three-minute stop, then 120 s at 250 W. Strava records no points
        // during the stop, so the time inside it is not data: the window skips it and the
        // value stays 250 W. Filling it with 0 W would report 210 W, and interpolating across
        // it would invent 250 W from points that do not exist.
        const time = [
            ...Array.from({ length: 120 }, (_, i) => i),
            ...Array.from({ length: 120 }, (_, i) => 300 + i)
        ];
        const watts = new Array(240).fill(250);
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(250);
    });

    it('keeps measured zero samples, which are real data', async () => {
        // The device kept recording while the athlete stopped: 60 s at 200 W, 60 s at 0 W,
        // then 480 s at 200 W, all at 1 Hz with no gap in the time stream. A 0 W sample is a
        // measurement, so it stays in the average and pulls it below 200 W.
        const time = Array.from({ length: 600 }, (_, i) => i);
        const watts = time.map(i => (i >= 60 && i < 120 ? 0 : 200));
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBeLessThan(200);
        expect(statistics.watts.normalized_power).toBeGreaterThan(0);
    });

    it('uses 10 s or five median intervals as the pause threshold, whichever is larger', () => {
        // Dense stream: the absolute 10 s rule wins over 5 x 1 s.
        expect(pauseGapLimit(Array.from({ length: 10 }, (_, i) => ({ time: i })))).toBe(10);
        // One point every 4 s: the median rule wins, 5 x 4 s = 20 s.
        const everyFourSeconds = Array.from({ length: 10 }, (_, i) => ({ time: i * 4 }));
        expect(pauseGapLimit(everyFourSeconds)).toBe(20);
        // `low` resolution spacing is far apart on purpose and is still not a pause.
        expect(pauseGapLimit(Array.from({ length: 10 }, (_, i) => ({ time: i * 54 })))).toBe(270);

        const sixteenSecondGap = [...Array.from({ length: 5 }, (_, i) => ({ time: i * 4 })), { time: 32 }];
        expect(splitAtPauses(sixteenSecondGap)).toHaveLength(1);
        const twentyFourSecondGap = [...Array.from({ length: 5 }, (_, i) => ({ time: i * 4 })), { time: 40 }];
        expect(splitAtPauses(twentyFourSecondGap)).toHaveLength(2);
    });

    it('interpolates linearly inside a segment at one sample per second', () => {
        expect(resampleSegmentTo1Hz([{ time: 0, value: 100 }, { time: 2, value: 300 }])).toEqual([100, 200, 300]);
    });

    it('does not read the wide spacing of a low resolution stream as pauses', async () => {
        // 90 minutes sampled every 54 s, as `low` resolution does, at a constant 200 W.
        const time = Array.from({ length: 101 }, (_, i) => i * 54);
        const watts = new Array(101).fill(200);
        const statistics = await summaryStatistics([createMockStream('time', time), createMockStream('watts', watts)]);
        expect(statistics.watts.normalized_power).toBe(200);
    });

    it('leaves the value out when the time stream is missing', async () => {
        const watts = new Array(600).fill(200);
        const statistics = await summaryStatistics([createMockStream('watts', watts)]);
        expect(statistics.watts.max).toBe(200);
        expect(statistics.watts.avg).toBe(200);
        expect(statistics.watts.normalized_power).toBeUndefined();
    });

    it('returns null from the helper when it has no time stream to measure with', () => {
        expect(calculateNormalizedPower([200, 200, 200])).toBeNull();
        expect(calculateNormalizedPower([200, 200, 200], [0, 1, 2])).toBeNull();
    });
});
