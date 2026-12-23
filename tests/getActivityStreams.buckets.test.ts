import { describe, expect, it, vi, beforeEach } from 'vitest';
import { bucketStreams, getActivityStreamsTool } from '../src/tools/getActivityStreams.js';
import { stravaApi } from '../src/stravaClient.js';

const seconds = (n: number) => Array.from({ length: n }, (_, i) => i);
const stream = (type: string, data: any[]) =>
    ({ type, data, series_type: 'time' as const, original_size: data.length, resolution: 'high' as const });
const bucket = (type: string, data: any[], time: number[], maxPoints: number): any[] =>
    bucketStreams([stream(type, data)], time, maxPoints)!.streams[0]!.data;

// Independent time-weighted mean: the line between recorded samples, read at every second
function expectedMean(time: number[], data: number[], from: number, to: number): number {
    let sum = 0;
    for (let s = from; s < to; s++) {
        const next = time.findIndex(t => t >= s);
        const previous = time[next] === s ? next : next - 1;
        const share = next === previous ? 0 : (s - time[previous]!) / (time[next]! - time[previous]!);
        sum += data[previous]! * (1 - share) + data[next]! * share;
    }
    return sum / (to - from);
}

describe('time buckets (#103)', () => {
    it('averages noisy power per interval and keeps a short spike as the max', () => {
        const watts = seconds(3600).map(i => (i * 7919) % 400);
        watts[1000] = 1200;
        const result = bucket('watts', watts, seconds(3600), 60);
        expect(result).toHaveLength(60);
        result.forEach((b, i) => {
            const samples = watts.slice(i * 60, (i + 1) * 60);
            expect(b.avg).toBe(Math.round(samples.reduce((x, y) => x + y, 0) / 60));
            expect(b.min).toBe(Math.min(...samples));
            expect(b.max).toBe(Math.max(...samples));
        });
        expect(result[16].max).toBe(1200);
    });

    it('does not turn 30/30 s intervals into slow waves', () => {
        const watts = seconds(3600).map(i => (i % 60 < 30 ? 300 : 100));
        for (const b of bucket('watts', watts, seconds(3600), 30)) {
            expect(b).toEqual({ avg: 200, min: 100, max: 300 });
        }
    });

    it('weights irregular samples by time, not by count', () => {
        const time = [0];
        while (time[time.length - 1]! < 599) time.push(Math.min(599, time[time.length - 1]! + 1 + (time.length % 5)));
        const altitude = time.map(t => -40 + 30 * Math.sin(t / 40));
        bucket('altitude', altitude, time, 10).forEach((b, i) => {
            expect(Math.abs(b.avg - expectedMean(time, altitude, i * 60, (i + 1) * 60))).toBeLessThanOrEqual(0.051);
        });
    });

    it('handles constant streams, negative values and measured zeros', () => {
        expect(bucket('altitude', Array(100).fill(-3.5), seconds(100), 4)).toEqual(Array(4).fill({ avg: -3.5, min: -3.5, max: -3.5 }));
        expect(bucket('watts', seconds(100).map(i => (i < 50 ? 200 : 0)), seconds(100), 2).map(b => b.avg)).toEqual([200, 0]);
        expect(bucket('watts', seconds(100).map(i => (i % 2 ? 200 : 0)), seconds(100), 2)[0].avg).toBe(100);
    });

    it('leaves a 20-minute pause empty instead of interpolating it', () => {
        const time = [...seconds(600), ...seconds(600).map(i => i + 1800)];
        const watts = time.map(t => (t < 600 ? 100 : 300));
        const result = bucket('watts', watts, time, 24);
        expect(result.slice(0, 6).every(b => b.avg === 100 && b.max === 100)).toBe(true);
        expect(result.slice(6, 18)).toEqual(Array(12).fill(null));
        expect(result.slice(18).every(b => b.avg === 300 && b.min === 300)).toBe(true);
    });

    it('keeps streams of slightly different lengths aligned to the end', () => {
        const { streams } = bucketStreams(
            [stream('time', seconds(1000)), stream('heartrate', seconds(997)), stream('distance', seconds(1000).map(i => i * 5))],
            seconds(1000), 100)!;
        expect(streams.map(s => s.data.length)).toEqual([100, 100, 100]);
        expect(streams[0]!.data.slice(0, 3)).toEqual([0, 10, 20]);
        expect(streams[1]!.data[99].max).toBe(996);
        expect(streams[2]!.data[99]).toBe(4995);
    });

    it('returns a recorded latlng point and the share of time moving', () => {
        const track = seconds(100).map(i => [i < 50 ? i : 50, i < 50 ? 0 : i - 50]);
        expect(bucket('latlng', track, seconds(100), 10)[4]).toEqual([45, 0]);
        expect(bucket('moving', seconds(100).map(i => i < 25), seconds(100), 2)).toEqual([0.5, 0]);
    });

    it('needs a time stream', () => {
        expect(bucketStreams([stream('watts', [1, 2, 3])], [], 2)).toBeNull();
    });
});

describe('max_points returns time buckets (#103)', () => {
    let get: any;
    const time = [...seconds(600), ...seconds(600).map(i => i + 1800)];
    const run = async (args: any) => JSON.parse((await getActivityStreamsTool.execute({ id: 1, ...args } as any)).content[0]!.text);

    beforeEach(() => {
        process.env.STRAVA_ACCESS_TOKEN = 'test-token';
        stravaApi.defaults = { headers: { common: {} } } as any;
        get = vi.spyOn(stravaApi, 'get').mockResolvedValue({
            data: [stream('time', time), stream('velocity_smooth', time.map(() => 5)), stream('latlng', time.map(() => [52, 4]))]
        } as any);
    });

    it('reads the full stream, ignores resolution and explains the values', async () => {
        const { metadata, data } = await run({ types: ['time', 'velocity_smooth', 'latlng'], resolution: 'low', max_points: 24 });
        expect(get.mock.calls.at(-1)[0]).not.toContain('resolution');
        expect(metadata).toMatchObject({ downsampled: true, original_points: 1200, bucket_seconds: 100, buckets: 24 });
        expect(metadata.method).toContain('longer than 10 s');
        expect(data.velocity_smooth.avg).toHaveLength(24);
        expect(data.velocity_smooth.avg[0]).toBe(5);
        expect(data.velocity_smooth.avg[10]).toBeNull();
    });

    it('fetches time for the buckets but returns only the requested streams', async () => {
        const { data } = await run({ types: ['velocity_smooth', 'latlng'], max_points: 24 });
        expect(get.mock.calls.at(-1)[0]).toContain('velocity_smooth,latlng,time');
        expect(Object.keys(data)).toEqual(['velocity_smooth', 'latlng']);
    });

    it('formats buckets and pauses in verbose output', async () => {
        const { data } = await run({ types: ['time', 'velocity_smooth', 'latlng'], max_points: 24, format: 'verbose' });
        expect(data.velocity_smooth[0].avg).toEqual({ meters_per_second: 5, kilometers_per_hour: 18 });
        expect(data.latlng[0]).toEqual({ latitude: 52, longitude: 4 });
        expect(data.latlng[10]).toBeNull();
    });

    it('still sends resolution when max_points is not set', async () => {
        await run({ types: ['time'] });
        expect(get.mock.calls.at(-1)[0]).toContain('resolution=low');
    });

    it('summarizes a stream too long to spread into Math.max', async () => {
        get.mockResolvedValue({ data: [stream('time', seconds(200000)), stream('heartrate', seconds(200000).map(() => 140))] });
        const { data, statistics } = await run({ max_points: 50 });
        expect(statistics.heartrate.max).toBe(140);
        expect(data.heartrate.avg).toEqual(Array(50).fill(140));
    });
});
