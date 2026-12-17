import type { Workout, WorkoutSegment } from "./workout.js";

/**
 * Build a Zwift `.zwo` workout file from a workout that has already passed
 * `WorkoutSchema` (#89). The input is trusted; nothing is checked or changed.
 * Power values are written as given: a fraction of FTP (bike) or of
 * threshold pace (run). Message offsets are also written as given: Zwift
 * counts them from the start of the block, for `IntervalsT` the whole block.
 */
export function workoutToZwo(workout: Workout): string {
    const lines = [
        "<workout_file>",
        `    <name>${escapeXml(workout.name)}</name>`,
        `    <description>${escapeXml(workout.description ?? "")}</description>`,
        `    <sportType>${workout.sport}</sportType>`,
        "    <workout>",
        ...workout.segments.flatMap(segmentLines),
        "    </workout>",
        "</workout_file>",
        "",
    ];
    return lines.join("\n");
}

function segmentLines(segment: WorkoutSegment): string[] {
    const [tag, attributes] = elementFor(segment);
    if (segment.cadence !== undefined) attributes.push(["Cadence", segment.cadence]);
    const open = `        <${tag} ${attributes.map(([k, v]) => `${k}="${v}"`).join(" ")}`;
    const messages = segment.messages ?? [];
    if (messages.length === 0) return [`${open}/>`];
    return [
        `${open}>`,
        ...messages.map((m) => `            <textevent timeoffset="${m.timeOffset}" message="${escapeXml(m.message)}"/>`),
        `        </${tag}>`,
    ];
}

function elementFor(segment: WorkoutSegment): [string, [string, number][]] {
    switch (segment.type) {
        case "warmup":
        case "cooldown":
        case "ramp": {
            const tag = { warmup: "Warmup", cooldown: "Cooldown", ramp: "Ramp" }[segment.type];
            return [tag, [["Duration", segment.duration], ["PowerLow", segment.powerLow], ["PowerHigh", segment.powerHigh]]];
        }
        case "steady":
            return ["SteadyState", [["Duration", segment.duration], ["Power", segment.power]]];
        case "intervals":
            return ["IntervalsT", [
                ["Repeat", segment.repeat],
                ["OnDuration", segment.onDuration],
                ["OffDuration", segment.offDuration],
                ["OnPower", segment.onPower],
                ["OffPower", segment.offPower],
            ]];
        case "freeride":
            return ["FreeRide", [["Duration", segment.duration]]];
    }
}

/**
 * Escape text for XML element content and attribute values, and drop
 * control characters that XML 1.0 does not allow at all.
 */
export function escapeXml(text: string): string {
    return text
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}
