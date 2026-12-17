import { describeError } from "../errorLog.js";
import { getAuthenticatedAthlete } from "../stravaClient.js";
import { WorkoutSchema, segmentDuration, type Workout, type WorkoutSegment } from "../workout.js";
import { workoutToZwo } from "../zwo.js";

const description = `Creates a Zwift workout (.zwo file) from a structured list of blocks.

Before calling this tool:
1. Read the athlete's recent training (the last 2-4 weeks of activities) and their FTP and power zones with the other tools.
2. Agree on a goal. If the user gave none, suggest one or two that fit the recent load. When in doubt about fatigue, suggest the easier option.
3. Describe the workout in plain language and ask the user to confirm it. Only call this tool after they confirm.

Input: durations are in seconds. Power is a fraction of FTP for bike workouts and of threshold pace for run workouts (1.0 = 100%), not watts. Messages are shown at timeOffset seconds from the start of their block; for intervals that is the start of the whole block, not of each repeat.

The result is a short summary and the .zwo XML. The user saves it as a .zwo file in Documents/Zwift/Workouts/<their Zwift ID>/. Tell the user the workout is a suggestion, not advice from a coach.`;

/** Time-weighted average power of the blocks that have a power target; free ride blocks are left out. */
export function averagePower(segments: WorkoutSegment[]): number | undefined {
    let work = 0;
    let time = 0;
    for (const s of segments) {
        if (s.type === "freeride") continue;
        const length = segmentDuration(s);
        const power =
            s.type === "steady" ? s.power
            : s.type === "intervals" ? (s.onPower * s.onDuration + s.offPower * s.offDuration) / (s.onDuration + s.offDuration)
            : (s.powerLow + s.powerHigh) / 2;
        work += power * length;
        time += length;
    }
    return time > 0 ? work / time : undefined;
}

function formatMinutes(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** The athlete's FTP in watts, or undefined when it is not set or Strava cannot be reached. */
async function readFtp(): Promise<number | undefined> {
    const token = process.env.STRAVA_ACCESS_TOKEN;
    if (!token) return undefined;
    try {
        const athlete = await getAuthenticatedAthlete(token);
        return athlete.ftp ?? undefined;
    } catch (error) {
        console.error("create-zwift-workout: could not read the FTP:", describeError(error));
        return undefined;
    }
}

export const createZwiftWorkoutTool = {
    name: "create-zwift-workout",
    description,
    inputSchema: WorkoutSchema,
    execute: async (workout: Workout) => {
        const xml = workoutToZwo(workout);
        const totalDuration = workout.segments.reduce((sum, s) => sum + segmentDuration(s), 0);
        const average = averagePower(workout.segments);
        // Watts only make sense for bike workouts; run power is a fraction of threshold pace.
        const ftp = workout.sport === "bike" ? await readFtp() : undefined;
        const averageWatts = average !== undefined && ftp !== undefined ? Math.round(average * ftp) : undefined;

        const reference = workout.sport === "bike" ? "FTP" : "threshold pace";
        let summary = `Created the Zwift workout "${workout.name}" (${workout.sport}): ${formatMinutes(totalDuration)}, ${workout.segments.length} block${workout.segments.length === 1 ? "" : "s"}`;
        if (average !== undefined) {
            summary += `, average ${Math.round(average * 100)}% of ${reference}`;
            if (averageWatts !== undefined) summary += ` (${averageWatts} W at an FTP of ${ftp} W)`;
        }
        summary += ".\nSave the XML below as a .zwo file in Documents/Zwift/Workouts/<your Zwift ID>/ and it appears under Custom Workouts in Zwift.";

        return {
            content: [
                { type: "text" as const, text: summary },
                { type: "text" as const, text: xml },
            ],
            structuredContent: {
                workout,
                totalDuration,
                averagePower: average ?? null,
                ftp: ftp ?? null,
                averageWatts: averageWatts ?? null,
                xml,
            },
        };
    },
};
