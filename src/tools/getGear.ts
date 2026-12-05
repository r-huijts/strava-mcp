import { z } from "zod";
import { getGearById, StravaDetailedGear } from "../stravaClient.js";

const name = "get-gear";

const description = `
Retrieves details for one piece of the athlete's gear (a bike or a pair of shoes) by its gear ID.

Use Cases:
- Check how much distance is on a bike or a pair of shoes
- Look up the brand, model and frame type of the gear used for an activity
- See whether a piece of gear is the athlete's primary one or is retired

Parameters:
- gearId (required): The Strava gear ID, e.g. "b12345" for a bike or "g12345" for shoes.

Where to find gear IDs:
- get-activity-details shows the ID of the gear used for an activity
- get-athlete-shoes lists the athlete's shoes with their IDs

Output Format:
Returns a human-readable summary of the gear. Distance is shown in kilometers.
`;

const inputSchema = z.object({
    gearId: z
        .string()
        .trim()
        .regex(/^[a-z]\d+$/, "Gear ID must be a letter followed by digits, e.g. b12345 (bike) or g12345 (shoes).")
        .describe('The Strava gear ID, e.g. "b12345" for a bike or "g12345" for shoes.'),
});

type GetGearInput = z.infer<typeof inputSchema>;

// Strava's frame_type values for bikes.
const FRAME_TYPES: Record<number, string> = {
    1: "Mountain bike",
    2: "Cross",
    3: "Road",
    4: "Time trial",
};

function gearKind(gear: StravaDetailedGear): "Bike" | "Shoes" | "Gear" {
    if (gear.id.startsWith("b") || gear.frame_type != null) return "Bike";
    if (gear.id.startsWith("g")) return "Shoes";
    return "Gear";
}

function formatGear(gear: StravaDetailedGear): string {
    const kind = gearKind(gear);
    const icon = kind === "Shoes" ? "👟" : kind === "Bike" ? "🚲" : "🎒";

    const lines = [
        `${icon} **${gear.name}** (ID: ${gear.id})`,
        `   - Type: ${kind}`,
    ];

    const brandAndModel = [gear.brand_name, gear.model_name].filter(Boolean).join(" ");
    if (brandAndModel) lines.push(`   - Brand / Model: ${brandAndModel}`);
    if (gear.nickname) lines.push(`   - Nickname: ${gear.nickname}`);
    if (gear.frame_type != null) {
        lines.push(`   - Frame Type: ${FRAME_TYPES[gear.frame_type] ?? `Unknown (${gear.frame_type})`}`);
    }
    lines.push(`   - Distance: ${(gear.distance / 1000).toFixed(2)} km`);
    lines.push(`   - Primary: ${gear.primary ? "Yes" : "No"}`);
    if (gear.retired != null) lines.push(`   - Retired: ${gear.retired ? "Yes" : "No"}`);
    if (gear.description) lines.push(`   - Description: ${gear.description}`);

    return lines.join("\n");
}

export const getGearTool = {
    name,
    description,
    inputSchema,
    execute: async ({ gearId }: GetGearInput) => {
        const token = process.env.STRAVA_ACCESS_TOKEN;

        if (!token) {
            console.error("Missing STRAVA_ACCESS_TOKEN environment variable.");
            return {
                content: [{ type: "text" as const, text: "Configuration error: Missing Strava access token." }],
                isError: true
            };
        }

        try {
            console.error(`Fetching gear ID: ${gearId}...`);
            const gear = await getGearById(token, gearId);

            console.error(`Successfully fetched gear: ${gear.name}`);
            return {
                content: [{ type: "text" as const, text: formatGear(gear) }]
            };
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error(`Error fetching gear ${gearId}: ${errorMessage}`);
            const userFriendlyMessage = errorMessage.includes("Record Not Found") || errorMessage.includes("404")
                ? `Gear with ID ${gearId} not found. Gear IDs are shown by get-activity-details and get-athlete-shoes.`
                : `An unexpected error occurred while fetching gear ${gearId}. Details: ${errorMessage}`;
            return {
                content: [{ type: "text" as const, text: `❌ ${userFriendlyMessage}` }],
                isError: true
            };
        }
    }
};
