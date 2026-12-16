import { beforeEach, describe, expect, it, vi } from "vitest";
import { averagePower, createZwiftWorkoutTool } from "../src/tools/createZwiftWorkout.js";
import { getAuthenticatedAthlete } from "../src/stravaClient.js";
import { WorkoutSchema, type Workout } from "../src/workout.js";

vi.mock("../src/stravaClient.js", () => ({
    getAuthenticatedAthlete: vi.fn(),
}));

// 5 min warmup at 0.5-0.7 (average 0.6), 3 x (60 s at 1.1 + 60 s at 0.5) (average 0.8), 2 min free ride.
const workout: Workout = WorkoutSchema.parse({
    name: "Threshold & more",
    sport: "bike",
    segments: [
        { type: "warmup", duration: 300, powerLow: 0.5, powerHigh: 0.7 },
        { type: "intervals", repeat: 3, onDuration: 60, offDuration: 60, onPower: 1.1, offPower: 0.5 },
        { type: "freeride", duration: 120 },
    ],
});

describe("create-zwift-workout tool", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
    });

    it("averages power over time and leaves free ride out", () => {
        // (0.6 * 300 + 0.8 * 360) / 660
        expect(averagePower(workout.segments)).toBeCloseTo(0.709, 3);
        expect(averagePower([{ type: "freeride", duration: 60 }])).toBeUndefined();
    });

    it("returns a summary with watts, the XML and structured content", async () => {
        vi.mocked(getAuthenticatedAthlete).mockResolvedValue({ ftp: 250 } as any);

        const result = await createZwiftWorkoutTool.execute(workout);

        expect(result.content[0].text).toContain('"Threshold & more" (bike): 13 min, 3 blocks, average 71% of FTP (177 W at an FTP of 250 W)');
        expect(result.content[1].text).toContain("<name>Threshold &amp; more</name>");
        expect(result.structuredContent).toMatchObject({ totalDuration: 780, ftp: 250, averageWatts: 177, workout });
        expect(result.structuredContent.xml).toBe(result.content[1].text);
    });

    it("leaves out watts when the FTP is not set or cannot be read", async () => {
        vi.mocked(getAuthenticatedAthlete).mockResolvedValueOnce({ ftp: null } as any);
        const noFtp = await createZwiftWorkoutTool.execute(workout);
        expect(noFtp.content[0].text).toContain("average 71% of FTP.");
        expect(noFtp.structuredContent.averageWatts).toBeNull();

        vi.mocked(getAuthenticatedAthlete).mockRejectedValueOnce(new Error("401"));
        const failed = await createZwiftWorkoutTool.execute(workout);
        expect(failed.content[0].text).toContain("average 71% of FTP.");

        delete process.env.STRAVA_ACCESS_TOKEN;
        const noToken = await createZwiftWorkoutTool.execute(workout);
        expect(noToken.structuredContent.ftp).toBeNull();
    });

    it("uses threshold pace for a run workout and does not read the FTP", async () => {
        const run = WorkoutSchema.parse({ name: "Tempo", sport: "run", segments: [{ type: "steady", duration: 1200, power: 0.85 }] });

        const result = await createZwiftWorkoutTool.execute(run);

        expect(result.content[0].text).toContain("(run): 20 min, 1 block, average 85% of threshold pace.");
        expect(getAuthenticatedAthlete).not.toHaveBeenCalled();
    });
});
