import { describe, expect, it } from 'vitest';
import { WorkoutSchema } from '../src/workout.js';

const workout = {
    name: 'Threshold 3x10',
    sport: 'bike',
    segments: [
        { type: 'warmup', duration: 600, powerLow: 0.5, powerHigh: 0.75 },
        { type: 'intervals', repeat: 3, onDuration: 600, offDuration: 300, onPower: 0.98, offPower: 0.55 },
        { type: 'steady', duration: 300, power: 0.65, cadence: 90, messages: [{ timeOffset: 0, message: 'Easy' }] },
        { type: 'ramp', duration: 120, powerLow: 0.6, powerHigh: 1.1 },
        { type: 'freeride', duration: 300 },
        { type: 'cooldown', duration: 300, powerLow: 0.6, powerHigh: 0.4 },
    ],
};

const withSegments = (segments: unknown[]) => ({ ...workout, segments });

describe('WorkoutSchema', () => {
    it('accepts every block type', () => {
        expect(WorkoutSchema.safeParse(workout).success).toBe(true);
    });

    it.each([0, 1.5, true])('rejects a duration of %s', (duration) => {
        expect(WorkoutSchema.safeParse(withSegments([{ type: 'steady', duration, power: 0.7 }])).success).toBe(false);
    });

    it.each([0.3, 2.0])('accepts power %s at the edge of the range', (power) => {
        expect(WorkoutSchema.safeParse(withSegments([{ type: 'steady', duration: 60, power }])).success).toBe(true);
    });

    it.each([0.2, 2.1])('rejects power %s outside 0.3-2.0', (power) => {
        expect(WorkoutSchema.safeParse(withSegments([{ type: 'steady', duration: 60, power }])).success).toBe(false);
    });

    it('accepts exactly 6 hours', () => {
        expect(WorkoutSchema.safeParse(withSegments([{ type: 'freeride', duration: 6 * 3600 }])).success).toBe(true);
    });

    it('rejects a workout longer than 6 hours', () => {
        const segments = [{ type: 'intervals', repeat: 4, onDuration: 3000, offDuration: 2500, onPower: 0.7, offPower: 0.5 }];
        expect(WorkoutSchema.safeParse(withSegments(segments)).success).toBe(false);
    });

    it('rejects a message at or after the end of its block, naming the block and message', () => {
        const result = WorkoutSchema.safeParse(withSegments([
            { type: 'freeride', duration: 60 },
            { type: 'steady', duration: 60, power: 0.7, messages: [{ timeOffset: 0, message: 'Go' }, { timeOffset: 60, message: 'Late' }] },
        ]));
        expect(result.success).toBe(false);
        expect(result.error?.issues).toHaveLength(1);
        expect(result.error?.issues[0].path).toEqual(['segments', 1, 'messages', 1, 'timeOffset']);
        expect(result.error?.issues[0].message).toBe('Message 2 of block 2 (steady) is at 60 seconds, but the block lasts 60 seconds');
    });

    it('rejects unknown fields instead of dropping them', () => {
        const result = WorkoutSchema.safeParse(withSegments([
            { type: 'steady', duration: 60, power: 1, message: [{ timeOffset: 5, message: 'go' }] },
        ]));
        expect(result.success).toBe(false);
        expect(result.error?.issues).toHaveLength(1);
        expect(result.error?.issues[0]).toMatchObject({ code: 'unrecognized_keys', keys: ['message'], path: ['segments', 0] });

        expect(WorkoutSchema.safeParse({ ...workout, title: 'Extra' }).success).toBe(false);
        const extraInMessage = [{ type: 'freeride', duration: 60, messages: [{ timeOffset: 5, message: 'go', text: 'go' }] }];
        expect(WorkoutSchema.safeParse(withSegments(extraInMessage)).success).toBe(false);
    });

    it('measures an intervals block over all repeats for message timing', () => {
        const intervals = { type: 'intervals', repeat: 3, onDuration: 60, offDuration: 60, onPower: 1.1, offPower: 0.5 };
        const at = (timeOffset: number) => withSegments([{ ...intervals, messages: [{ timeOffset, message: 'Push' }] }]);
        expect(WorkoutSchema.safeParse(at(359)).success).toBe(true);
        expect(WorkoutSchema.safeParse(at(360)).success).toBe(false);
    });

    it('rejects a repeat of 0', () => {
        const segments = [{ type: 'intervals', repeat: 0, onDuration: 60, offDuration: 60, onPower: 1, offPower: 0.5 }];
        expect(WorkoutSchema.safeParse(withSegments(segments)).success).toBe(false);
    });

    it('rejects an unknown block type or sport', () => {
        expect(WorkoutSchema.safeParse(withSegments([{ type: 'sprint', duration: 30 }])).success).toBe(false);
        expect(WorkoutSchema.safeParse({ ...workout, sport: 'swim' }).success).toBe(false);
    });
});
