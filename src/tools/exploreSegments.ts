// import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"; // Removed
import { z } from "zod";
import {
    getAuthenticatedAthlete,
    exploreSegments as fetchExploreSegments, // Renamed import
    StravaExplorerResponse
} from "../stravaClient.js";

const ExploreSegmentsInputSchema = z.object({
    bounds: z.string()
        .regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/, "Bounds must be in the format: south_west_lat,south_west_lng,north_east_lat,north_east_lng")
        .describe("The geographical area to search, specified as a comma-separated string: south_west_lat,south_west_lng,north_east_lat,north_east_lng"),
    activityType: z.enum(["running", "riding"])
        .optional()
        .describe("Filter segments by activity type (optional: 'running' or 'riding')."),
    minCat: z.number().int().min(0).max(5).optional()
        .describe("Filter by minimum climb category (optional, 0-5). Requires riding activityType."),
    maxCat: z.number().int().min(0).max(5).optional()
        .describe("Filter by maximum climb category (optional, 0-5). Requires riding activityType."),
});

type ExploreSegmentsInput = z.infer<typeof ExploreSegmentsInputSchema>;

export const EXTENDED_ACCESS_URL = "https://developers.strava.com/";

export const EXTENDED_ACCESS_MESSAGE =
    "❌ Strava refused access to segment exploration. Since September 1, 2026, Strava only serves " +
    "this endpoint (`segments/explore`) to apps with Extended Access, so it fails for apps on the " +
    `Standard tier. To use this tool, apply for Extended Access through Strava's developer program: ${EXTENDED_ACCESS_URL}`;

/**
 * True when a `segments/explore` call failed with an authorization status (401 or 403).
 * `handleApiError` reports a failed request as "Strava API Error in <context> (<status>): <message>".
 */
export function isExploreAccessDenied(error: unknown): boolean {
    return error instanceof Error && /\((?:401|403)\):/.test(error.message);
}

// Export the tool definition directly
export const exploreSegments = {
    name: "explore-segments",
    description:
        "Searches for popular segments within a given geographical area. " +
        "Note: since September 1, 2026, Strava only allows this for apps with Extended Access; " +
        "other apps get an error explaining this.",
    inputSchema: ExploreSegmentsInputSchema,
    execute: async ({ bounds, activityType, minCat, maxCat }: ExploreSegmentsInput) => {
        const token = process.env.STRAVA_ACCESS_TOKEN;

        if (!token || token === 'YOUR_STRAVA_ACCESS_TOKEN_HERE') {
            console.error("Missing or placeholder STRAVA_ACCESS_TOKEN in .env");
            return {
                content: [{ type: "text" as const, text: "❌ Configuration Error: STRAVA_ACCESS_TOKEN is missing or not set in the .env file." }],
                isError: true,
            };
        }
        if ((minCat !== undefined || maxCat !== undefined) && activityType !== 'riding') {
            return {
                content: [{ type: "text" as const, text: "❌ Input Error: Climb category filters (minCat, maxCat) require activityType to be 'riding'." }],
                isError: true,
            };
        }

        try {
            console.error(`Exploring segments within bounds: ${bounds}...`);
            const athlete = await getAuthenticatedAthlete(token);
            let response: StravaExplorerResponse;
            try {
                response = await fetchExploreSegments(token, bounds, activityType, minCat, maxCat);
            } catch (error) {
                // Only the explore call itself: a 401 from the athlete lookup above is a token problem.
                if (isExploreAccessDenied(error)) {
                    console.error("explore-segments: Strava denied segments/explore (Extended Access required).");
                    return {
                        content: [{ type: "text" as const, text: EXTENDED_ACCESS_MESSAGE }],
                        isError: true,
                    };
                }
                throw error;
            }
            console.error(`Found ${response.segments?.length ?? 0} segments.`);

            if (!response.segments || response.segments.length === 0) {
                return { content: [{ type: "text" as const, text: " MNo segments found in the specified area with the given filters." }] };
            }

            const distanceFactor = athlete.measurement_preference === 'feet' ? 0.000621371 : 0.001;
            const distanceUnit = athlete.measurement_preference === 'feet' ? 'mi' : 'km';
            const elevationFactor = athlete.measurement_preference === 'feet' ? 3.28084 : 1;
            const elevationUnit = athlete.measurement_preference === 'feet' ? 'ft' : 'm';

            const segmentItems = response.segments.map(segment => {
                const distance = (segment.distance * distanceFactor).toFixed(2);
                const elevDifference = (segment.elev_difference * elevationFactor).toFixed(0);
                const text = `
🗺️ **${segment.name}** (ID: ${segment.id})
   - Climb: Cat ${segment.climb_category_desc} (${segment.climb_category})
   - Distance: ${distance} ${distanceUnit}
   - Avg Grade: ${segment.avg_grade}%
   - Elev Difference: ${elevDifference} ${elevationUnit}
   - Starred: ${segment.starred ? 'Yes' : 'No'}
                `.trim();
                const item: { type: "text", text: string } = { type: "text" as const, text };
                return item;
            });

            const responseText = `**Found Segments:**\n\n${segmentItems.map(item => item.text).join("\n---\n")}`;

            return { content: [{ type: "text" as const, text: responseText }] };
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : "An unknown error occurred";
            console.error("Error in explore-segments tool:", errorMessage);
            return {
                content: [{ type: "text" as const, text: `❌ API Error: ${errorMessage}` }],
                isError: true,
            };
        }
    }
};

// Remove the old registration function
/*
export function registerExploreSegmentsTool(server: McpServer) {
    server.tool(
        exploreSegments.name,
        exploreSegments.description,
        exploreSegments.inputSchema.shape,
        exploreSegments.execute
    );
}
*/ 