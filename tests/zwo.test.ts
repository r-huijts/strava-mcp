import { describe, expect, it } from 'vitest';
import { WorkoutSchema } from '../src/workout.js';
import { escapeXml, workoutToZwo } from '../src/zwo.js';

describe('workoutToZwo', () => {
    it('writes every block type with its attributes, cadence and messages', () => {
        const workout = WorkoutSchema.parse({
            name: 'Threshold 3x10',
            description: 'Three blocks at threshold',
            sport: 'bike',
            segments: [
                { type: 'warmup', duration: 600, powerLow: 0.5, powerHigh: 0.75 },
                {
                    type: 'intervals', repeat: 3, onDuration: 600, offDuration: 300, onPower: 0.98, offPower: 0.55,
                    cadence: 90, messages: [{ timeOffset: 0, message: 'Settle in' }, { timeOffset: 1800, message: 'Last one' }],
                },
                { type: 'steady', duration: 300, power: 0.65 },
                { type: 'ramp', duration: 120, powerLow: 0.6, powerHigh: 1.1 },
                { type: 'freeride', duration: 300 },
                { type: 'cooldown', duration: 300, powerLow: 0.6, powerHigh: 0.4 },
            ],
        });

        expect(workoutToZwo(workout)).toBe([
            '<workout_file>',
            '    <name>Threshold 3x10</name>',
            '    <description>Three blocks at threshold</description>',
            '    <sportType>bike</sportType>',
            '    <workout>',
            '        <Warmup Duration="600" PowerLow="0.5" PowerHigh="0.75"/>',
            '        <IntervalsT Repeat="3" OnDuration="600" OffDuration="300" OnPower="0.98" OffPower="0.55" Cadence="90">',
            '            <textevent timeoffset="0" message="Settle in"/>',
            '            <textevent timeoffset="1800" message="Last one"/>',
            '        </IntervalsT>',
            '        <SteadyState Duration="300" Power="0.65"/>',
            '        <Ramp Duration="120" PowerLow="0.6" PowerHigh="1.1"/>',
            '        <FreeRide Duration="300"/>',
            '        <Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.4"/>',
            '    </workout>',
            '</workout_file>',
            '',
        ].join('\n'));
    });

    it('writes a run workout and an empty description when none is given', () => {
        const zwo = workoutToZwo(WorkoutSchema.parse({
            name: 'Easy run', sport: 'run', segments: [{ type: 'steady', duration: 1800, power: 0.7 }],
        }));
        expect(zwo).toContain('<sportType>run</sportType>');
        expect(zwo).toContain('<description></description>');
    });

    it('escapes the name, description and messages', () => {
        const zwo = workoutToZwo(WorkoutSchema.parse({
            name: 'Tom & Jerry <3',
            description: 'Use "big" gears & don\'t stop',
            sport: 'bike',
            segments: [{ type: 'steady', duration: 60, power: 1, messages: [{ timeOffset: 0, message: '"Go" <now> & \'hold\'' }] }],
        }));
        expect(zwo).toContain('<name>Tom &amp; Jerry &lt;3</name>');
        expect(zwo).toContain('<description>Use &quot;big&quot; gears &amp; don&apos;t stop</description>');
        expect(zwo).toContain('message="&quot;Go&quot; &lt;now&gt; &amp; &apos;hold&apos;"');
    });
});

describe('escapeXml', () => {
    it('drops characters that XML does not allow, and keeps tabs and newlines', () => {
        expect(escapeXml('a\u0000b\u0007c\u001Fd\te\nf\uFFFEg\uFFFF')).toBe('abcd\te\nfg');
    });

    it('escapes text that already looks like an entity', () => {
        expect(escapeXml('&amp;')).toBe('&amp;amp;');
    });
});
