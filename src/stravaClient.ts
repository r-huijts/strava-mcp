import axios from "axios";
import { z } from "zod";
import { parseSegmentEffortResponse } from "./ids.js";
import { describeError } from './errorLog.js';

// --- Axios Instance & Interceptor --- 
// Create an Axios instance to apply interceptors globally for this client
export const stravaApi = axios.create({
    baseURL: 'https://www.strava.com/api/v3'
});

// Add a request interceptor (can be used for logging or modifying requests)
stravaApi.interceptors.request.use(config => {
    // REMOVE DEBUG LOGS - Interfere with MCP Stdio transport
    // let authHeaderLog = 'Not Set';
    // const authHeaderValue = config.headers?.Authorization;
    // if (typeof authHeaderValue === 'string') {
    //     authHeaderLog = `${authHeaderValue.substring(0, 12)}...[REDACTED]`;
    // }
    // console.error(`[DEBUG stravaClient] Sending Request: ${config.method?.toUpperCase()} ${config.url}`);
    // console.error(`[DEBUG stravaClient] Authorization Header: ${authHeaderLog}` );
    return config;
}, error => {
    console.error('[DEBUG stravaClient] Request Error Interceptor:', describeError(error));
    return Promise.reject(error);
});
// ----------------------------------

// Strava 64-bit IDs rounded by JSON.parse exceed Number.MAX_SAFE_INTEGER,
// which Zod 4's z.number().int() rejects; exact values are carried in id_str.
const StravaResponseIdSchema = z.number().refine(Number.isInteger, {
    message: "Expected integer",
});

// Define the expected structure of a Strava activity (add more fields as needed)
const StravaActivitySchema = z.object({
    id: StravaResponseIdSchema.optional(), // Include ID for recent activities
    id_str: z.string().nullish(), // Same ID as a string; exact for 64-bit IDs
    name: z.string(),
    distance: z.number(),
    start_date: z.iso.datetime(),
    // Keep commonly used fields so downstream filters/formatters work.
    // Note: Zod strips unknown keys by default.
    type: z.string().optional(),
    sport_type: z.string().optional(),
    moving_time: z.number().int().optional(),
});

// Define the expected response structure for the activities endpoint
const StravaActivitiesResponseSchema = z.array(StravaActivitySchema);

// Define the expected structure for the Authenticated Athlete response
const BaseAthleteSchema = z.object({
    id: StravaResponseIdSchema,
    id_str: z.string().nullish(), // Same ID as a string; exact for 64-bit IDs
    resource_state: z.number().int(),
});
const DetailedAthleteSchema = BaseAthleteSchema.extend({
    username: z.string().nullable(),
    firstname: z.string(),
    lastname: z.string(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    country: z.string().nullable(),
    sex: z.enum(["M", "F"]).nullable(),
    premium: z.boolean(),
    summit: z.boolean(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
    profile_medium: z.url(),
    profile: z.url(),
    weight: z.number().optional().nullable(),
    ftp: z.number().optional().nullable(),
    measurement_preference: z.enum(["feet", "meters"]).optional().nullable(),
    bikes: z.array(z.object({
        id: z.string(),
        name: z.string(),
        primary: z.boolean().optional(),
        resource_state: z.number().int().optional(),
        distance: z.number().optional(),
    })).optional().nullable(),
    shoes: z.array(z.object({
        id: z.string(),
        name: z.string(),
        primary: z.boolean().optional(),
        resource_state: z.number().int().optional(),
        distance: z.number().optional(),
        converted_distance: z.number().optional(),
    })).optional().nullable(),
    // Add other fields as needed (e.g., follower_count, friend_count, ftp, clubs, bikes, shoes)
});

// Type alias for the inferred athlete type
export type StravaAthlete = z.infer<typeof DetailedAthleteSchema>;

const SummaryAthleteSchema = BaseAthleteSchema.extend({
    firstname: z.string().optional(),
    lastname: z.string().optional(),
    profile_medium: z.url().optional(),
    profile: z.url().optional(),
}).passthrough();
export type StravaSummaryAthlete = z.infer<typeof SummaryAthleteSchema>;

const ActivityKudoerSchema = z.object({
    resource_state: z.number().int(),
    firstname: z.string().optional(),
    lastname: z.string().optional(),
    profile_medium: z.url().optional(),
    profile: z.url().optional(),
}).passthrough();
export type StravaActivityKudoer = z.infer<typeof ActivityKudoerSchema>;

// --- Stats Schemas ---
// Schema for individual activity totals (like runs, rides, swims)
const ActivityTotalSchema = z.object({
    count: z.number().int(),
    distance: z.number(), // In meters
    moving_time: z.number().int(), // In seconds
    elapsed_time: z.number().int(), // In seconds
    elevation_gain: z.number(), // In meters
    achievement_count: z.number().int().optional().nullable(), // Optional based on Strava docs examples
});

// Schema for the overall athlete stats response
const ActivityStatsSchema = z.object({
    biggest_ride_distance: z.number().optional().nullable(),
    biggest_climb_elevation_gain: z.number().optional().nullable(),
    recent_ride_totals: ActivityTotalSchema,
    recent_run_totals: ActivityTotalSchema,
    recent_swim_totals: ActivityTotalSchema,
    ytd_ride_totals: ActivityTotalSchema,
    ytd_run_totals: ActivityTotalSchema,
    ytd_swim_totals: ActivityTotalSchema,
    all_ride_totals: ActivityTotalSchema,
    all_run_totals: ActivityTotalSchema,
    all_swim_totals: ActivityTotalSchema,
});
export type StravaStats = z.infer<typeof ActivityStatsSchema>;

// --- Club Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-SummaryClub
const SummaryClubSchema = z.object({
    id: z.number().int(),
    resource_state: z.number().int(),
    name: z.string(),
    profile_medium: z.url(),
    cover_photo: z.url().nullable(),
    cover_photo_small: z.url().nullable(),
    sport_type: z.string(), // cycling, running, triathlon, other
    activity_types: z.array(z.string()), // More specific types
    city: z.string(),
    state: z.string(),
    country: z.string(),
    private: z.boolean(),
    member_count: z.number().int(),
    featured: z.boolean(),
    verified: z.boolean(),
    url: z.string().nullable(),
});
export type StravaClub = z.infer<typeof SummaryClubSchema>;
const StravaClubsResponseSchema = z.array(SummaryClubSchema);

// --- Gear Schema ---
const SummaryGearSchema = z.object({
    id: z.string(),
    resource_state: z.number().int(),
    primary: z.boolean(),
    name: z.string(),
    distance: z.number(), // Distance in meters for the gear
}).nullable().optional(); // Activity might not have gear or it might be null

// Based on https://developers.strava.com/docs/reference/#api-models-DetailedGear
// Fields past `distance` are optional: Strava leaves them null or omits them for some gear.
const DetailedGearSchema = z.object({
    id: z.string(), // "b12345" for bikes, "g12345" for shoes
    resource_state: z.number().int(),
    primary: z.boolean(),
    name: z.string(),
    distance: z.number(), // Meters
    brand_name: z.string().nullish(),
    model_name: z.string().nullish(),
    frame_type: z.number().int().nullish(), // Bikes only
    description: z.string().nullish(),
    nickname: z.string().nullish(),
    retired: z.boolean().nullish(),
});
export type StravaDetailedGear = z.infer<typeof DetailedGearSchema>;

// --- Map Schema ---
const MapSchema = z.object({
    id: z.string(),
    summary_polyline: z.string().optional().nullable(),
    resource_state: z.number().int(),
}).nullable(); // Activity might not have a map

// --- Segment Schema ---
const SummarySegmentSchema = z.object({
    id: z.number().int(),
    name: z.string(),
    activity_type: z.string(),
    distance: z.number(),
    average_grade: z.number(),
    maximum_grade: z.number(),
    elevation_high: z.number().optional().nullable(),
    elevation_low: z.number().optional().nullable(),
    start_latlng: z.array(z.number()).optional().nullable(),
    end_latlng: z.array(z.number()).optional().nullable(),
    climb_category: z.number().int().optional().nullable(),
    city: z.string().optional().nullable(),
    state: z.string().optional().nullable(),
    country: z.string().optional().nullable(),
    private: z.boolean().optional(),
    starred: z.boolean().optional(),
});

const DetailedSegmentSchema = SummarySegmentSchema.extend({
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
    total_elevation_gain: z.number().optional().nullable(),
    map: MapSchema, // Now defined above
    effort_count: z.number().int(),
    athlete_count: z.number().int(),
    hazardous: z.boolean(),
    star_count: z.number().int(),
});

export type StravaSegment = z.infer<typeof SummarySegmentSchema>;
export type StravaDetailedSegment = z.infer<typeof DetailedSegmentSchema>;
const StravaSegmentsResponseSchema = z.array(SummarySegmentSchema);

// --- Explorer Schemas ---
// Based on https://developers.strava.com/docs/reference/#api-models-ExplorerSegment
const ExplorerSegmentSchema = z.object({
    id: z.number().int(),
    name: z.string(),
    climb_category: z.number().int(),
    climb_category_desc: z.string(), // e.g., "NC", "4", "3", "2", "1", "HC"
    avg_grade: z.number(),
    start_latlng: z.array(z.number()),
    end_latlng: z.array(z.number()),
    elev_difference: z.number(),
    distance: z.number(), // meters
    points: z.string(), // Encoded polyline
    starred: z.boolean().optional(), // Only included if authenticated
});

// Based on https://developers.strava.com/docs/reference/#api-models-ExplorerResponse
const ExplorerResponseSchema = z.object({
    segments: z.array(ExplorerSegmentSchema),
});
export type StravaExplorerSegment = z.infer<typeof ExplorerSegmentSchema>;
export type StravaExplorerResponse = z.infer<typeof ExplorerResponseSchema>;

// --- Detailed Activity Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-DetailedActivity
const DetailedActivitySchema = z.object({
    id: StravaResponseIdSchema,
    id_str: z.string().nullish(), // Same ID as a string; exact for 64-bit IDs
    resource_state: z.number().int(), // Should be 3 for detailed
    athlete: BaseAthleteSchema, // Contains athlete ID
    name: z.string(),
    distance: z.number().optional(), // Optional for stationary activities
    moving_time: z.number().int().optional(),
    elapsed_time: z.number().int(),
    total_elevation_gain: z.number().optional(),
    type: z.string(), // e.g., "Run", "Ride"
    sport_type: z.string(),
    start_date: z.iso.datetime(),
    start_date_local: z.iso.datetime(),
    timezone: z.string(),
    start_latlng: z.array(z.number()).nullable(),
    end_latlng: z.array(z.number()).nullable(),
    achievement_count: z.number().int().optional(),
    kudos_count: z.number().int(),
    comment_count: z.number().int(),
    athlete_count: z.number().int().optional(), // Number of athletes on the activity
    photo_count: z.number().int(),
    map: MapSchema,
    trainer: z.boolean(),
    commute: z.boolean(),
    manual: z.boolean(),
    private: z.boolean(),
    flagged: z.boolean(),
    gear_id: z.string().nullable(), // ID of the gear used
    average_speed: z.number().optional(),
    max_speed: z.number().optional(),
    average_cadence: z.number().optional().nullable(),
    average_temp: z.number().int().optional().nullable(),
    average_watts: z.number().optional().nullable(), // Rides only
    max_watts: z.number().int().optional().nullable(), // Rides only
    weighted_average_watts: z.number().int().optional().nullable(), // Rides only
    kilojoules: z.number().optional().nullable(), // Rides only
    device_watts: z.boolean().optional().nullable(), // Rides only
    has_heartrate: z.boolean(),
    average_heartrate: z.number().optional().nullable(),
    max_heartrate: z.number().optional().nullable(),
    calories: z.number().optional(),
    description: z.string().nullable(),
    // photos: // Add PhotosSummary schema if needed
    gear: SummaryGearSchema,
    device_name: z.string().optional().nullable(),
    perceived_exertion: z.number().optional().nullable(),
    suffer_score: z.number().optional().nullable(),
    // segment_efforts: // Add DetailedSegmentEffort schema if needed
    // splits_metric: // Add Split schema if needed
    // splits_standard: // Add Split schema if needed
    // laps: // Add Lap schema if needed
    // best_efforts: // Add DetailedSegmentEffort schema if needed
});
export type StravaDetailedActivity = z.infer<typeof DetailedActivitySchema>;

// --- Meta Schemas ---
// Based on https://developers.strava.com/docs/reference/#api-models-MetaActivity
const MetaActivitySchema = z.object({
    id: StravaResponseIdSchema,
    id_str: z.string().nullish(), // Not in Strava's MetaActivity model today; kept if it is ever sent
});

// BaseAthleteSchema serves as MetaAthleteSchema (id only needed for effort)

// --- Segment Effort Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-DetailedSegmentEffort
const DetailedSegmentEffortSchema = z.object({
    // String, not number: segment efforts have no id_str, and the parser quotes
    // this id so a 64-bit value is not rounded by JSON.parse.
    id: z.string().regex(/^[1-9]\d*$/),
    activity: MetaActivitySchema,
    athlete: BaseAthleteSchema,
    segment: SummarySegmentSchema, // Reuse SummarySegmentSchema
    name: z.string(), // Segment name
    elapsed_time: z.number().int(), // seconds
    moving_time: z.number().int(), // seconds
    start_date: z.iso.datetime(),
    start_date_local: z.iso.datetime(),
    distance: z.number(), // meters
    start_index: z.number().int().optional().nullable(),
    end_index: z.number().int().optional().nullable(),
    average_cadence: z.number().optional().nullable(),
    device_watts: z.boolean().optional().nullable(),
    average_watts: z.number().optional().nullable(),
    average_heartrate: z.number().optional().nullable(),
    max_heartrate: z.number().optional().nullable(),
    kom_rank: z.number().int().optional().nullable(), // 1-10, null if not in top 10
    pr_rank: z.number().int().optional().nullable(), // 1, 2, 3, or null
    hidden: z.boolean().optional().nullable(),
});
export type StravaDetailedSegmentEffort = z.infer<typeof DetailedSegmentEffortSchema>;

// --- Route Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-Route
const RouteSchema = z.object({
    athlete: BaseAthleteSchema, // Reuse BaseAthleteSchema
    description: z.string().nullable(),
    distance: z.number(), // meters
    elevation_gain: z.number().nullable(), // meters
    id: StravaResponseIdSchema,
    id_str: z.string(),
    map: MapSchema, // Reuse MapSchema
    map_urls: z.object({ // Assuming structure based on context
        retina_url: z.url().optional().nullable(),
        url: z.url().optional().nullable(),
    }).optional().nullable(),
    name: z.string(),
    private: z.boolean(),
    resource_state: z.number().int(),
    starred: z.boolean(),
    sub_type: z.number().int(), // 1 for "road", 2 for "mtb", 3 for "cx", 4 for "trail", 5 for "mixed"
    type: z.number().int(), // 1 for "ride", 2 for "run"
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
    estimated_moving_time: z.number().int().optional().nullable(), // seconds
    segments: z.array(SummarySegmentSchema).optional().nullable(), // Array of segments within the route
    timestamp: z.number().int().optional().nullable(), // Added based on common patterns
});
export type StravaRoute = z.infer<typeof RouteSchema>;
const StravaRoutesResponseSchema = z.array(RouteSchema);

// --- Token Refresh Functionality ---
import { loadConfig, updateTokens } from './config.js';

/**
 * Refreshes the Strava API access token using the refresh token
 * @returns The new access token
 */
async function refreshAccessToken(): Promise<string> {
    // Load config from all sources (env vars, config file, .env)
    const config = await loadConfig();
    
    const refreshToken = config.refreshToken;
    const clientId = config.clientId;
    const clientSecret = config.clientSecret;

    if (!refreshToken || !clientId || !clientSecret) {
        throw new Error("Missing refresh credentials. Please connect your Strava account first using the 'connect-strava' tool.");
    }

    try {
        console.error('🔄 Refreshing Strava access token...');
        const response = await axios.post('https://www.strava.com/oauth/token', {
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token'
        });

        // Update tokens in environment variables for the current process
        const newAccessToken = response.data.access_token;
        const newRefreshToken = response.data.refresh_token;
        const expiresAt = response.data.expires_at;

        if (!newAccessToken || !newRefreshToken) {
            throw new Error('Refresh response missing required tokens');
        }

        // Update tokens in config file and process.env
        await updateTokens(newAccessToken, newRefreshToken, expiresAt);

        console.error(`✅ Token refreshed. New token expires: ${new Date(expiresAt * 1000).toLocaleString()}`);
        return newAccessToken;
    } catch (error) {
        console.error('Failed to refresh access token:', describeError(error));
        throw new Error(`Failed to refresh Strava access token: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/**
 * Helper function to handle API errors with token refresh capability
 * @param error - The caught error
 * @param context - The context in which the error occurred
 * @param retryFn - Optional function to retry after token refresh
 * @returns Never returns normally, always throws an error or returns via retryFn
 */
export async function handleApiError<T>(error: unknown, context: string, retryFn?: () => Promise<T>): Promise<T> {
    // Check if it's an authentication error (401) that might be fixed by refreshing the token
    if (axios.isAxiosError(error) && error.response?.status === 401 && retryFn) {
        try {
            console.error(`🔑 Authentication error in ${context}. Attempting to refresh token...`);
            await refreshAccessToken();

            // Return the result of the retry function if it succeeds
            console.error(`🔄 Retrying ${context} after token refresh...`);
            return await retryFn();
        } catch (refreshError) {
            console.error(`❌ Token refresh failed: ${refreshError instanceof Error ? refreshError.message : String(refreshError)}`);
            // Fall through to normal error handling if refresh fails
        }
    }

    // Check for subscription error (402)
    if (axios.isAxiosError(error) && error.response?.status === 402) {
        console.error(`🔒 Subscription Required in ${context}. Status: 402`);
        // Throw a specific error type or use a unique message
        throw new Error(`SUBSCRIPTION_REQUIRED: Access to this feature requires a Strava subscription. Context: ${context}`);
    }

    // Standard error handling (existing code)
    if (axios.isAxiosError(error)) {
        const status = error.response?.status || 'Unknown';
        const responseData = error.response?.data;
        const message = (typeof responseData === 'object' && responseData !== null && 'message' in responseData && typeof responseData.message === 'string')
            ? responseData.message
            : error.message;
        console.error(`Strava API request failed in ${context} with status ${status}: ${message}`);
        // Include response data in error log if helpful (be careful with sensitive data)
        if (responseData) {
            console.error(`Response data (${context}):`, JSON.stringify(responseData, null, 2));
        }
        throw new Error(`Strava API Error in ${context} (${status}): ${message}`);
    } else if (error instanceof Error) {
        console.error(`An unexpected error occurred in ${context}:`, describeError(error));
        throw new Error(`An unexpected error occurred in ${context}: ${error.message}`);
    } else {
        console.error(`An unknown error object was caught in ${context}:`, describeError(error));
        throw new Error(`An unknown error occurred in ${context}: ${String(error)}`);
    }
}

/**
 * Fetches recent activities for the authenticated athlete from the Strava API.
 *
 * @param accessToken - The Strava API access token.
 * @param perPage - The number of activities to fetch per page (default: 30).
 * @returns A promise that resolves to an array of Strava activities.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getRecentActivities(accessToken: string, perPage = 30): Promise<any[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        const response = await stravaApi.get<unknown>("athlete/activities", {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: { per_page: perPage }
        });

        const validationResult = StravaActivitiesResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API response validation failed (getRecentActivities):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        // Pass a retry function to handleApiError
        return await handleApiError<any[]>(error, 'getRecentActivities', async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getRecentActivities(newToken, perPage);
        });
    }
}

/**
 * Fetches all activities for the authenticated athlete with pagination and date filtering.
 * Automatically handles multiple pages to retrieve complete activity history.
 *
 * @param accessToken - The Strava API access token.
 * @param params - Parameters for filtering and pagination.
 * @returns A promise that resolves to an array of all matching Strava activities.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getAllActivities(
    accessToken: string, 
    params: GetAllActivitiesParams = {}
): Promise<any[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    const { 
        page = 1, 
        perPage = 200, // Max allowed by Strava
        before,
        after,
        onProgress
    } = params;

    const allActivities: any[] = [];
    let currentPage = page;
    let hasMore = true;

    try {
        while (hasMore) {
            // Build query parameters
            const queryParams: Record<string, any> = {
                page: currentPage,
                per_page: perPage
            };
            
            // Add date filters if provided
            if (before !== undefined) queryParams.before = before;
            if (after !== undefined) queryParams.after = after;

            // Fetch current page
            const response = await stravaApi.get<unknown>("athlete/activities", {
                headers: { Authorization: `Bearer ${accessToken}` },
                params: queryParams
            });

            const validationResult = StravaActivitiesResponseSchema.safeParse(response.data);

            if (!validationResult.success) {
                console.error(`Strava API response validation failed (getAllActivities page ${currentPage}):`, validationResult.error);
                throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
            }

            const activities = validationResult.data;
            
            // Add activities to collection
            allActivities.push(...activities);
            
            // Report progress if callback provided
            if (onProgress) {
                onProgress(allActivities.length, currentPage);
            }

            // Check if we should continue
            // Stop if we got fewer activities than requested (indicating last page)
            hasMore = activities.length === perPage;
            currentPage++;

            // Add a small delay to be respectful of rate limits
            if (hasMore) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }

        return allActivities;
    } catch (error) {
        // If it's an auth error and we're on first page, try token refresh
        if (currentPage === 1) {
            return await handleApiError<any[]>(error, 'getAllActivities', async () => {
                const newToken = process.env.STRAVA_ACCESS_TOKEN!;
                return getAllActivities(newToken, params);
            });
        }
        // For subsequent pages, just throw the error
        throw error;
    }
}

/**
 * Fetches profile information for the authenticated athlete.
 *
 * @param accessToken - The Strava API access token.
 * @returns A promise that resolves to the detailed athlete profile.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getAuthenticatedAthlete(accessToken: string): Promise<StravaAthlete> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        const response = await stravaApi.get<unknown>("athlete", {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        // Validate the response data against the Zod schema
        const validationResult = DetailedAthleteSchema.safeParse(response.data);

        if (!validationResult.success) {
            // Log the raw response data on validation failure for debugging
            console.error("Strava API raw response data (getAuthenticatedAthlete):", JSON.stringify(response.data, null, 2));
            console.error("Strava API response validation failed (getAuthenticatedAthlete):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        // Type assertion is safe here due to successful validation
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaAthlete>(error, 'getAuthenticatedAthlete', async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getAuthenticatedAthlete(newToken);
        });
    }
}

/**
 * Updates the authenticated athlete's weight in kilograms.
 *
 * @param accessToken - The Strava API access token.
 * @param weight - The athlete weight in kilograms.
 * @returns A promise that resolves to the updated athlete profile.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function updateAthleteWeight(accessToken: string, weight: number): Promise<StravaAthlete> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!Number.isFinite(weight) || weight <= 0) {
        throw new Error("A valid athlete weight in kilograms is required.");
    }

    try {
        const response = await stravaApi.put<unknown>(
            "athlete",
            { weight },
            {
                headers: { Authorization: `Bearer ${accessToken}` }
            }
        );

        const validationResult = DetailedAthleteSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API response validation failed (updateAthleteWeight):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaAthlete>(error, `updateAthleteWeight to ${weight}kg`, async () => {
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return updateAthleteWeight(newToken, weight);
        });
    }
}

/**
 * Fetches activity statistics for a specific athlete.
 *
 * @param accessToken - The Strava API access token.
 * @param athleteId - The ID of the athlete whose stats are being requested.
 * @returns A promise that resolves to the athlete's activity statistics.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getAthleteStats(accessToken: string, athleteId: number | string): Promise<StravaStats> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!athleteId) {
        throw new Error("Athlete ID is required to fetch stats.");
    }

    try {
        const response = await stravaApi.get<unknown>(`athletes/${athleteId}/stats`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const validationResult = ActivityStatsSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API response validation failed (getAthleteStats):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaStats>(error, `getAthleteStats for ID ${athleteId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getAthleteStats(newToken, athleteId);
        });
    }
}

/**
 * Fetches detailed information for a specific activity by its ID.
 *
 * @param accessToken - The Strava API access token.
 * @param activityId - The ID of the activity to fetch.
 * @returns A promise that resolves to the detailed activity data.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getActivityById(accessToken: string, activityId: number | string): Promise<StravaDetailedActivity> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!activityId) {
        throw new Error("Activity ID is required to fetch details.");
    }

    try {
        const response = await stravaApi.get<unknown>(`activities/${activityId}`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const validationResult = DetailedActivitySchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getActivityById: ${activityId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaDetailedActivity>(error, `getActivityById for ID ${activityId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getActivityById(newToken, activityId);
        });
    }
}

/**
 * Lists the clubs the authenticated athlete belongs to.
 *
 * @param accessToken - The Strava API access token.
 * @returns A promise that resolves to an array of the athlete's clubs.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function listAthleteClubs(accessToken: string): Promise<StravaClub[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        const response = await stravaApi.get<unknown>("athlete/clubs", {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const validationResult = StravaClubsResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API validation failed (listAthleteClubs):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaClub[]>(error, 'listAthleteClubs', async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return listAthleteClubs(newToken);
        });
    }
}

/**
 * Lists the segments starred by the authenticated athlete.
 *
 * @param accessToken - The Strava API access token.
 * @returns A promise that resolves to an array of the athlete's starred segments.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function listStarredSegments(accessToken: string): Promise<StravaSegment[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        // Strava API uses page/per_page but often defaults reasonably for lists like this.
        // Add pagination parameters if needed later.
        const response = await stravaApi.get<unknown>("segments/starred", {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const validationResult = StravaSegmentsResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API validation failed (listStarredSegments):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaSegment[]>(error, 'listStarredSegments', async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return listStarredSegments(newToken);
        });
    }
}

/**
 * Fetches detailed information for a specific segment by its ID.
 *
 * @param accessToken - The Strava API access token.
 * @param segmentId - The ID of the segment to fetch.
 * @returns A promise that resolves to the detailed segment data.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getSegmentById(accessToken: string, segmentId: number): Promise<StravaDetailedSegment> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!segmentId) {
        throw new Error("Segment ID is required.");
    }

    try {
        const response = await stravaApi.get<unknown>(`segments/${segmentId}`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const validationResult = DetailedSegmentSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getSegmentById: ${segmentId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaDetailedSegment>(error, `getSegmentById for ID ${segmentId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getSegmentById(newToken, segmentId);
        });
    }
}

/**
 * Returns the top 10 segments matching a specified query.
 *
 * @param accessToken - The Strava API access token.
 * @param bounds - String representing the latitudes and longitudes for the corners of the search map, `latitude,longitude,latitude,longitude`.
 * @param activityType - Optional filter for activity type ("running" or "riding").
 * @param minCat - Optional minimum climb category filter.
 * @param maxCat - Optional maximum climb category filter.
 * @returns A promise that resolves to the explorer response containing matching segments.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function exploreSegments(
    accessToken: string,
    bounds: string,
    activityType?: 'running' | 'riding',
    minCat?: number,
    maxCat?: number
): Promise<StravaExplorerResponse> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!bounds || !/^-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(bounds)) {
        throw new Error("Valid bounds (lat,lng,lat,lng) are required for exploring segments.");
    }

    const params: Record<string, any> = {
        bounds: bounds,
    };
    if (activityType) params.activity_type = activityType;
    if (minCat !== undefined) params.min_cat = minCat;
    if (maxCat !== undefined) params.max_cat = maxCat;

    try {
        const response = await stravaApi.get<unknown>("segments/explore", {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: params
        });

        const validationResult = ExplorerResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API validation failed (exploreSegments):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaExplorerResponse>(error, `exploreSegments with bounds ${bounds}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return exploreSegments(newToken, bounds, activityType, minCat, maxCat);
        });
    }
}

/**
 * Stars or unstars a segment for the authenticated athlete.
 *
 * @param accessToken - The Strava API access token.
 * @param segmentId - The ID of the segment to star/unstar.
 * @param starred - Boolean indicating whether to star (true) or unstar (false) the segment.
 * @returns A promise that resolves to the detailed segment data after the update.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function starSegment(accessToken: string, segmentId: number, starred: boolean): Promise<StravaDetailedSegment> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!segmentId) {
        throw new Error("Segment ID is required to star/unstar.");
    }
    if (starred === undefined) {
        throw new Error("Starred status (true/false) is required.");
    }

    try {
        const response = await stravaApi.put<unknown>(
            `segments/${segmentId}/starred`,
            { starred: starred }, // Data payload for the PUT request
            {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json' // Important for PUT requests with body
                }
            }
        );

        // The response is expected to be the updated DetailedSegment
        const validationResult = DetailedSegmentSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (starSegment: ${segmentId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaDetailedSegment>(error, `starSegment for ID ${segmentId} with starred=${starred}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return starSegment(newToken, segmentId, starred);
        });
    }
}

/**
 * Fetches detailed information about a specific segment effort by its ID.
 *
 * @param accessToken - The Strava API access token.
 * @param effortId - The ID of the segment effort to fetch.
 * @returns A promise that resolves to the detailed segment effort data.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getSegmentEffort(accessToken: string, effortId: string): Promise<StravaDetailedSegmentEffort> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!effortId) {
        throw new Error("Segment Effort ID is required to fetch details.");
    }

    try {
        const response = await stravaApi.get<unknown>(`segment_efforts/${effortId}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            // Keep the raw body. The default JSON parse would round a 64-bit effort id.
            responseType: "text",
            transformResponse: [parseSegmentEffortResponse],
        });

        const validationResult = DetailedSegmentEffortSchema.safeParse(parseSegmentEffortResponse(response.data));

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getSegmentEffort: ${effortId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaDetailedSegmentEffort>(error, `getSegmentEffort for ID ${effortId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getSegmentEffort(newToken, effortId);
        });
    }
}

/**
 * Fetches a list of segment efforts for a given segment, filtered by date range for the authenticated athlete.
 *
 * @param accessToken - The Strava API access token.
 * @param segmentId - The ID of the segment.
 * @param startDateLocal - Optional ISO 8601 start date.
 * @param endDateLocal - Optional ISO 8601 end date.
 * @param perPage - Optional number of items per page.
 * @returns A promise that resolves to an array of segment efforts.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function listSegmentEfforts(
    accessToken: string,
    segmentId: number,
    params: SegmentEffortsParams = {}
): Promise<StravaDetailedSegmentEffort[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!segmentId) {
        throw new Error("Segment ID is required to list efforts.");
    }

    const { startDateLocal, endDateLocal, perPage } = params;

    const queryParams: Record<string, any> = {
        segment_id: segmentId,
    };
    if (startDateLocal) queryParams.start_date_local = startDateLocal;
    if (endDateLocal) queryParams.end_date_local = endDateLocal;
    if (perPage) queryParams.per_page = perPage;

    try {
        const response = await stravaApi.get<unknown>("segment_efforts", {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: queryParams,
            // Keep the raw body. The default JSON parse would round a 64-bit effort id.
            responseType: "text",
            transformResponse: [parseSegmentEffortResponse],
        });

        // Response is an array of DetailedSegmentEffort
        const validationResult = z.array(DetailedSegmentEffortSchema).safeParse(parseSegmentEffortResponse(response.data));

        if (!validationResult.success) {
            console.error(`Strava API validation failed (listSegmentEfforts: segment ${segmentId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaDetailedSegmentEffort[]>(error, `listSegmentEfforts for segment ID ${segmentId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return listSegmentEfforts(newToken, segmentId, params);
        });
    }
}

// Add the missing interface for segment efforts parameters
export interface SegmentEffortsParams {
    startDateLocal?: string;
    endDateLocal?: string;
    perPage?: number;
}

// Interface for getAllActivities parameters
export interface GetAllActivitiesParams {
    page?: number;
    perPage?: number;
    before?: number; // epoch timestamp in seconds
    after?: number; // epoch timestamp in seconds
    onProgress?: (fetched: number, page: number) => void;
}

/**
 * Lists routes created by a specific athlete.
 *
 * @param accessToken - The Strava API access token.
 * @param athleteId - The ID of the athlete whose routes are being requested.
 * @param page - Optional page number for pagination.
 * @param perPage - Optional number of items per page.
 * @returns A promise that resolves to an array of the athlete's routes.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function listAthleteRoutes(accessToken: string, page = 1, perPage = 30): Promise<StravaRoute[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        const response = await stravaApi.get<unknown>("athlete/routes", {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: {
                page: page,
                per_page: perPage
            }
        });

        const validationResult = StravaRoutesResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error("Strava API validation failed (listAthleteRoutes):", validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;

    } catch (error) {
        return await handleApiError<StravaRoute[]>(error, 'listAthleteRoutes', async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return listAthleteRoutes(newToken, page, perPage);
        });
    }
}

/**
 * Fetches detailed information for a specific route by its ID.
 *
 * @param accessToken - The Strava API access token.
 * @param routeId - The ID of the route to fetch.
 * @returns A promise that resolves to the detailed route data.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getRouteById(accessToken: string, routeId: string): Promise<StravaRoute> {
    const url = `routes/${routeId}`;
    try {
        const response = await stravaApi.get(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        // Validate the response against the Zod schema
        const validatedRoute = RouteSchema.parse(response.data);
        return validatedRoute;
    } catch (error) {
        return await handleApiError<StravaRoute>(error, `fetching route ${routeId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getRouteById(newToken, routeId);
        });
    }
}

/**
 * Fetches the GPX data for a specific route.
 * Note: This endpoint returns raw GPX data (XML string), not JSON.
 * @param accessToken Strava API access token
 * @param routeId The ID of the route to export
 * @returns Promise resolving to the GPX data as a string
 */
export async function exportRouteGpx(accessToken: string, routeId: string): Promise<string> {
    const url = `routes/${routeId}/export_gpx`;
    try {
        // Expecting text/xml response, Axios should handle it as string
        const response = await stravaApi.get<string>(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
            // Ensure response is treated as text
            responseType: 'text',
        });
        if (typeof response.data !== 'string') {
            throw new Error('Invalid response format received from Strava API for GPX export.');
        }
        return response.data;
    } catch (error) {
        return await handleApiError<string>(error, `exporting route ${routeId} as GPX`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return exportRouteGpx(newToken, routeId);
        });
    }
}

/**
 * Fetches the TCX data for a specific route.
 * Note: This endpoint returns raw TCX data (XML string), not JSON.
 * @param accessToken Strava API access token
 * @param routeId The ID of the route to export
 * @returns Promise resolving to the TCX data as a string
 */
export async function exportRouteTcx(accessToken: string, routeId: string): Promise<string> {
    const url = `routes/${routeId}/export_tcx`;
    try {
        // Expecting text/xml response, Axios should handle it as string
        const response = await stravaApi.get<string>(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
            // Ensure response is treated as text
            responseType: 'text',
        });
        if (typeof response.data !== 'string') {
            throw new Error('Invalid response format received from Strava API for TCX export.');
        }
        return response.data;
    } catch (error) {
        return await handleApiError<string>(error, `exporting route ${routeId} as TCX`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return exportRouteTcx(newToken, routeId);
        });
    }
}

// --- Photo Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-Photo
const PhotoSchema = z.object({
    id: z.number().int().nullable().optional(), // Photo ID (may be null for some sources)
    unique_id: z.string().nullable().optional(), // Unique identifier
    urls: z.record(z.string(), z.string()).optional(), // Maps size names (e.g., "100", "600", "1800") to URLs
    source: z.number().int().optional(), // 1 = Strava, 2 = Instagram
    uploaded_at: z.string().optional().nullable(),
    created_at: z.string().optional().nullable(),
    created_at_local: z.string().optional().nullable(),
    location: z.array(z.number()).nullable().optional(), // [lat, lng]
    caption: z.string().nullable().optional(),
    activity_id: z.number().int().optional(),
    activity_name: z.string().optional().nullable(),
    resource_state: z.number().int().optional(),
    athlete_id: z.number().int().optional().nullable(),
    post_id: z.number().int().nullable().optional(),
    default_photo: z.boolean().optional(),
    type: z.union([z.string(), z.number()]).optional(), // Can be number (1) or string ("InstagramPhoto")
    status: z.number().int().optional(), // Processing status
    placeholder_image: z.object({
        light_url: z.string().optional(),
        dark_url: z.string().optional(),
    }).nullable().optional(),
    sizes: z.record(z.string(), z.array(z.number())).optional(), // Maps size names to [width, height]
    cursor: z.any().nullable().optional(), // Pagination cursor
});

export type StravaPhoto = z.infer<typeof PhotoSchema>;
const StravaPhotosResponseSchema = z.array(PhotoSchema);

// --- Lap Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-Lap and user-provided image
const LapSchema = z.object({
    id: z.number().int(),
    resource_state: z.number().int(),
    name: z.string(),
    activity: BaseAthleteSchema, // Reusing BaseAthleteSchema for {id, resource_state}
    athlete: BaseAthleteSchema, // Reusing BaseAthleteSchema for {id, resource_state}
    elapsed_time: z.number().int(), // In seconds
    moving_time: z.number().int(), // In seconds
    start_date: z.iso.datetime(),
    start_date_local: z.iso.datetime(),
    distance: z.number(), // In meters
    start_index: z.number().int().optional().nullable(), // Index in the activity stream
    end_index: z.number().int().optional().nullable(), // Index in the activity stream
    total_elevation_gain: z.number().optional().nullable(), // In meters
    average_speed: z.number().optional().nullable(), // In meters per second
    max_speed: z.number().optional().nullable(), // In meters per second
    average_cadence: z.number().optional().nullable(), // RPM
    average_watts: z.number().optional().nullable(), // Rides only
    device_watts: z.boolean().optional().nullable(), // Whether power sensor was used
    average_heartrate: z.number().optional().nullable(), // Average heart rate during lap
    max_heartrate: z.number().optional().nullable(), // Max heart rate during lap
    lap_index: z.number().int(), // The position of this lap in the activity
    split: z.number().int().optional().nullable(), // Associated split number (e.g., for marathons)
});

export type StravaLap = z.infer<typeof LapSchema>;
const StravaLapsResponseSchema = z.array(LapSchema);

/**
 * Retrieves the laps for a specific activity.
 * @param accessToken The Strava API access token.
 * @param activityId The ID of the activity.
 * @returns A promise resolving to an array of lap objects.
 */
export async function getActivityLaps(accessToken: string, activityId: number | string): Promise<StravaLap[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        const response = await stravaApi.get(`/activities/${activityId}/laps`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });

        const validationResult = StravaLapsResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getActivityLaps: ${activityId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaLap[]>(error, `getActivityLaps(${activityId})`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getActivityLaps(newToken, activityId);
        });
    }
}

// --- Zone Schemas ---
const DistributionBucketSchema = z.object({
    max: z.number(),
    min: z.number(),
    time: z.number().int(), // Time in seconds spent in this bucket
});

const ZoneSchema = z.object({
    min: z.number(),
    max: z.number().optional(), // Max might be absent for the last zone
});

const HeartRateZoneSchema = z.object({
    custom_zones: z.boolean(),
    zones: z.array(ZoneSchema),
    distribution_buckets: z.array(DistributionBucketSchema).optional(), // Optional based on sample
    resource_state: z.number().int().optional(), // Optional based on sample
    sensor_based: z.boolean().optional(), // Optional based on sample
    points: z.number().int().optional(), // Optional based on sample
    type: z.literal('heartrate').optional(), // Optional based on sample
});

const PowerZoneSchema = z.object({
    zones: z.array(ZoneSchema),
    distribution_buckets: z.array(DistributionBucketSchema).optional(), // Optional based on sample
    resource_state: z.number().int().optional(), // Optional based on sample
    sensor_based: z.boolean().optional(), // Optional based on sample
    points: z.number().int().optional(), // Optional based on sample
    type: z.literal('power').optional(), // Optional based on sample
});

// Combined Zones Response Schema
const AthleteZonesSchema = z.object({
    heart_rate: HeartRateZoneSchema.optional(), // Heart rate zones might not be set
    power: PowerZoneSchema.optional(), // Power zones might not be set
});

export type StravaAthleteZones = z.infer<typeof AthleteZonesSchema>;

/**
 * Retrieves the heart rate and power zones for the authenticated athlete.
 * @param accessToken The Strava API access token.
 * @returns A promise resolving to the athlete's zone data.
 */
export async function getAthleteZones(accessToken: string): Promise<StravaAthleteZones> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    try {
        const response = await stravaApi.get<unknown>("/athlete/zones", {
            headers: { Authorization: `Bearer ${accessToken}` },
        });

        const validationResult = AthleteZonesSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getAthleteZones):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        // Note: This endpoint requires profile:read_all scope
        // Handle potential 403 Forbidden if scope is missing, or 402 if it becomes sub-only?
        return await handleApiError<StravaAthleteZones>(error, `getAthleteZones`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getAthleteZones(newToken);
        });
    }
}

/**
 * Fetches photos associated with a specific activity.
 *
 * @param accessToken - The Strava API access token.
 * @param activityId - The ID of the activity to fetch photos for.
 * @param size - Size of photos to return in pixels (default: 2048). Required to get actual URLs instead of placeholders.
 * @returns A promise that resolves to an array of photos for the activity.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getActivityPhotos(
    accessToken: string,
    activityId: number | string,
    size: number = 2048
): Promise<StravaPhoto[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!activityId) {
        throw new Error("Activity ID is required to fetch photos.");
    }

    // photo_sources=true is required to get native Strava photos (not just Instagram)
    // size parameter is required to get actual URLs instead of placeholders
    const params: Record<string, any> = {
        photo_sources: true,
        size: size
    };

    try {
        const response = await stravaApi.get<unknown>(`activities/${activityId}/photos`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: params
        });

        const validationResult = StravaPhotosResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getActivityPhotos: ${activityId}):`, JSON.stringify(validationResult.error.issues, null, 2));
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaPhoto[]>(error, `getActivityPhotos for ID ${activityId}`, async () => {
            // Use new token from environment after refresh
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getActivityPhotos(newToken, activityId, size);
        });
    }
}

// --- Activity Kudoers ---

const StravaActivityKudoersResponseSchema = z.array(ActivityKudoerSchema);

/**
 * Fetches athletes who gave kudos to a specific activity.
 *
 * @param accessToken - The Strava API access token.
 * @param activityId - The ID of the activity to fetch kudoers for.
 * @param page - Page number for pagination (default: 1).
 * @param perPage - Number of kudoers per page (default: 30).
 * @returns A promise that resolves to an array of athletes who kudoed the activity.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getActivityKudoers(
    accessToken: string,
    activityId: number,
    page: number = 1,
    perPage: number = 30
): Promise<StravaActivityKudoer[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!activityId) {
        throw new Error("Activity ID is required to fetch kudoers.");
    }

    try {
        const response = await stravaApi.get<unknown>(`activities/${activityId}/kudos`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: {
                page,
                per_page: perPage
            }
        });

        const validationResult = StravaActivityKudoersResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getActivityKudoers: ${activityId}):`, JSON.stringify(validationResult.error.issues, null, 2));
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaActivityKudoer[]>(error, `getActivityKudoers for ID ${activityId}`, async () => {
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getActivityKudoers(newToken, activityId, page, perPage);
        });
    }
}

// --- Gear ---

/**
 * Fetches a single piece of gear (a bike or a pair of shoes) by its ID.
 *
 * @param accessToken - The Strava API access token.
 * @param gearId - The gear ID, e.g. "b12345" for a bike or "g12345" for shoes.
 * @returns A promise that resolves to the detailed gear data.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getGearById(accessToken: string, gearId: string): Promise<StravaDetailedGear> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!gearId) {
        throw new Error("Gear ID is required.");
    }

    try {
        // Gear IDs are strings, so encode them to keep the request on the gear/{id} path.
        const response = await stravaApi.get<unknown>(`gear/${encodeURIComponent(gearId)}`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const validationResult = DetailedGearSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getGearById: ${gearId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaDetailedGear>(error, `getGearById for ID ${gearId}`, async () => {
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getGearById(newToken, gearId);
        });
    }
}

// --- Segment Leaderboard ---

const LeaderboardEntrySchema = z.object({
    athlete_name: z.string(),
    elapsed_time: z.number(),
    moving_time: z.number(),
    start_date: z.string(),
    rank: z.number(),
    average_watts: z.number().optional(),
    average_hr: z.number().optional()
}).passthrough();

const LeaderboardResponseSchema = z.object({
    effort_count: z.number(),
    entry_count: z.number(),
    entries: z.array(LeaderboardEntrySchema)
}).passthrough();

export type StravaLeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;
export type StravaLeaderboardResponse = z.infer<typeof LeaderboardResponseSchema>;

export interface SegmentLeaderboardParams {
    gender?: 'M' | 'F';
    age_group?: string;
    weight_class?: string;
    following?: boolean;
    club_id?: number;
    date_range?: string;
    per_page?: number;
    page?: number;
}

/**
 * Fetches the leaderboard for a specific segment.
 *
 * @param accessToken - The Strava API access token.
 * @param segmentId - The ID of the segment.
 * @param params - Optional filtering parameters.
 * @returns A promise that resolves to the leaderboard response.
 * @throws Throws an error if the API request fails or the response format is unexpected.
 */
export async function getSegmentLeaderboard(
    accessToken: string,
    segmentId: number,
    params: SegmentLeaderboardParams = {}
): Promise<StravaLeaderboardResponse> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }
    if (!segmentId) {
        throw new Error("Segment ID is required.");
    }

    const queryParams: Record<string, any> = {};
    if (params.per_page != null) queryParams.per_page = params.per_page;
    if (params.page != null) queryParams.page = params.page;
    if (params.gender) queryParams.gender = params.gender;
    if (params.age_group) queryParams.age_group = params.age_group;
    if (params.weight_class) queryParams.weight_class = params.weight_class;
    if (params.following) queryParams.following = params.following;
    if (params.club_id) queryParams.club_id = params.club_id;
    if (params.date_range) queryParams.date_range = params.date_range;

    try {
        const response = await stravaApi.get<unknown>(
            `segments/${segmentId}/leaderboard`,
            {
                headers: { Authorization: `Bearer ${accessToken}` },
                params: queryParams
            }
        );

        const validationResult = LeaderboardResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getSegmentLeaderboard: ${segmentId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }
        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaLeaderboardResponse>(error, `getSegmentLeaderboard for segment ${segmentId}`, async () => {
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getSegmentLeaderboard(newToken, segmentId, params);
        });
    }
}

// --- Comment Schema ---
// Based on https://developers.strava.com/docs/reference/#api-models-Comment
const CommentAthleteSchema = z.object({
    firstname: z.string(),
    lastname: z.string(),
});

const CommentSchema = z.object({
    id: StravaResponseIdSchema,
    activity_id: StravaResponseIdSchema,
    text: z.string(),
    athlete: CommentAthleteSchema,
    created_at: z.string().datetime(),
    cursor: z.string().optional().nullable(),
});

export type StravaComment = z.infer<typeof CommentSchema>;
const StravaCommentsResponseSchema = z.array(CommentSchema);

/**
 * Fetches comments for a specific activity.
 *
 * @param accessToken - The Strava API access token.
 * @param activityId - The ID of the activity.
 * @param pageSize - Number of comments per page (default: 30).
 * @param afterCursor - Cursor for pagination.
 * @returns A promise that resolves to an array of comments.
 */
export async function getActivityComments(
    accessToken: string,
    activityId: number | string,
    pageSize: number = 30,
    afterCursor?: string
): Promise<StravaComment[]> {
    if (!accessToken) {
        throw new Error("Strava access token is required.");
    }

    const params: Record<string, any> = {
        page_size: pageSize,
    };
    if (afterCursor) params.after_cursor = afterCursor;

    try {
        const response = await stravaApi.get<unknown>(`activities/${activityId}/comments`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            params,
        });

        const validationResult = StravaCommentsResponseSchema.safeParse(response.data);

        if (!validationResult.success) {
            console.error(`Strava API validation failed (getActivityComments: ${activityId}):`, validationResult.error);
            throw new Error(`Invalid data format received from Strava API: ${validationResult.error.message}`);
        }

        return validationResult.data;
    } catch (error) {
        return await handleApiError<StravaComment[]>(error, `getActivityComments for activity ${activityId}`, async () => {
            const newToken = process.env.STRAVA_ACCESS_TOKEN!;
            return getActivityComments(newToken, activityId, pageSize, afterCursor);
        });
    }
}
