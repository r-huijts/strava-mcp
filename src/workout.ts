import { z } from "zod";

/**
 * Workout data for the planned `create-zwift-workout` tool (#89).
 * Durations are in seconds. Power is a fraction of FTP for bike workouts and
 * a fraction of threshold pace for run workouts, as in Zwift.
 */

export const MIN_POWER = 0.3;
export const MAX_POWER = 2.0;
export const MAX_TOTAL_DURATION = 6 * 60 * 60;

const duration = z.number().int().positive();
const power = z
    .number()
    .min(MIN_POWER)
    .max(MAX_POWER)
    .describe("Fraction of FTP (bike) or of threshold pace (run), not watts; 1.0 = 100%");

const blockOptions = {
    cadence: z.number().int().positive().optional(),
    messages: z
        .array(z.strictObject({ timeOffset: z.number().int().min(0), message: z.string().min(1) }))
        .optional(),
};

const rangeBlock = <T extends "warmup" | "cooldown" | "ramp">(type: T) =>
    z.strictObject({ type: z.literal(type), duration, powerLow: power, powerHigh: power, ...blockOptions });

export const SegmentSchema = z.discriminatedUnion("type", [
    rangeBlock("warmup"),
    rangeBlock("cooldown"),
    rangeBlock("ramp"),
    z.strictObject({ type: z.literal("steady"), duration, power, ...blockOptions }),
    z.strictObject({
        type: z.literal("intervals"),
        repeat: z.number().int().positive(),
        onDuration: duration,
        offDuration: duration,
        onPower: power,
        offPower: power,
        ...blockOptions,
    }),
    z.strictObject({ type: z.literal("freeride"), duration, ...blockOptions }),
]);

export type WorkoutSegment = z.infer<typeof SegmentSchema>;

export function segmentDuration(segment: WorkoutSegment): number {
    return segment.type === "intervals"
        ? segment.repeat * (segment.onDuration + segment.offDuration)
        : segment.duration;
}

export const WorkoutSchema = z
    .strictObject({
        name: z.string().trim().min(1),
        description: z.string().optional(),
        sport: z
            .enum(["bike", "run"])
            .describe("bike: power values are a fraction of FTP; run: a fraction of threshold pace"),
        segments: z.array(SegmentSchema).min(1),
    })
    .superRefine((w, ctx) => {
        w.segments.forEach((segment, i) => {
            const length = segmentDuration(segment);
            segment.messages?.forEach((m, j) => {
                if (m.timeOffset >= length) {
                    ctx.addIssue({
                        code: "custom",
                        path: ["segments", i, "messages", j, "timeOffset"],
                        message: `Message ${j + 1} of block ${i + 1} (${segment.type}) is at ${m.timeOffset} seconds, but the block lasts ${length} seconds`,
                    });
                }
            });
        });
        if (w.segments.reduce((sum, s) => sum + segmentDuration(s), 0) > MAX_TOTAL_DURATION) {
            ctx.addIssue({
                code: "custom",
                path: ["segments"],
                message: `Total duration must be at most ${MAX_TOTAL_DURATION} seconds (6 hours)`,
            });
        }
    });

export type Workout = z.infer<typeof WorkoutSchema>;
