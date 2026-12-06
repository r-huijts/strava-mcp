#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { getServerInfo, SERVER_NAME } from "./serverInfo.js";

// Import all tool definitions with the correct names
import { getAthleteProfile } from './tools/getAthleteProfile.js';
import { getAthleteStatsTool } from "./tools/getAthleteStats.js";
import { getActivityDetailsTool } from "./tools/getActivityDetails.js";
import { getRecentActivities } from "./tools/getRecentActivities.js";
import { listAthleteClubs } from './tools/listAthleteClubs.js';
import { listStarredSegments } from './tools/listStarredSegments.js';
import { getSegmentTool } from "./tools/getSegment.js";
import { exploreSegments } from './tools/exploreSegments.js';
import { starSegment } from './tools/starSegment.js';
import { getSegmentEffortTool } from './tools/getSegmentEffort.js';
import { listSegmentEffortsTool } from './tools/listSegmentEfforts.js';
import { listAthleteRoutesTool } from './tools/listAthleteRoutes.js';
import { getRouteTool } from './tools/getRoute.js';
import { exportRouteGpx } from './tools/exportRouteGpx.js';
import { exportRouteTcx } from './tools/exportRouteTcx.js';
import { getActivityStreamsTool } from './tools/getActivityStreams.js';
import { getActivityLapsTool } from './tools/getActivityLaps.js';
import { getAthleteZonesTool } from './tools/getAthleteZones.js';
import { getAthleteShoesTool } from './tools/getAthleteShoes.js';
import { getAllActivities } from './tools/getAllActivities.js';
import { getActivityPhotosTool } from './tools/getActivityPhotos.js';
import { getActivityKudoersTool } from './tools/getActivityKudoers.js';
import { getGearTool } from './tools/getGear.js';
import { getServerVersionTool } from "./tools/getServerVersion.js";
import { connectStravaTool, disconnectStravaTool, checkStravaConnectionTool } from './tools/connectStrava.js';
import { getSegmentLeaderboardTool } from './tools/getSegmentLeaderboard.js';
import { updateAthleteWeightTool } from "./tools/updateAthleteWeight.js";
import { getActivityCommentsTool } from './tools/getActivityComments.js';
import { loadConfig } from './config.js';
import { describeError } from './errorLog.js';

// Import the actual client function
// import {
//     // exportRouteGpx as exportRouteGpxClient, // Removed unused alias
//     // exportRouteTcx as exportRouteTcxClient, // Removed unused alias
//     getActivityLaps as getActivityLapsClient
// } from './stravaClient.js';

// Load .env file explicitly from project root
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const envPath = path.join(projectRoot, '.env');
// REMOVE THIS DEBUG LOG - Interferes with MCP Stdio transport
// console.log(`[DEBUG] Attempting to load .env file from: ${envPath}`);
dotenv.config({ path: envPath });

const { version: serverVersion } = getServerInfo();

const server = new McpServer({
    name: SERVER_NAME,
    version: serverVersion
});

// Register all tools using server.tool and the correct imported objects
server.tool(
    getAthleteProfile.name,
    getAthleteProfile.description,
    {},
    getAthleteProfile.execute
);
server.tool(
    getAthleteStatsTool.name, 
    getAthleteStatsTool.description,
    getAthleteStatsTool.inputSchema?.shape ?? {},
    getAthleteStatsTool.execute
);
server.tool(
    getActivityDetailsTool.name, 
    getActivityDetailsTool.description,
    getActivityDetailsTool.inputSchema?.shape ?? {},
    getActivityDetailsTool.execute
);
server.tool(
    getRecentActivities.name,
    getRecentActivities.description,
    getRecentActivities.inputSchema?.shape ?? {},
    getRecentActivities.execute
);
server.tool(
    listAthleteClubs.name,
    listAthleteClubs.description,
    {},
    listAthleteClubs.execute
);
server.tool(
    listStarredSegments.name,
    listStarredSegments.description,
    {},
    listStarredSegments.execute
);
server.tool(
    getSegmentTool.name, 
    getSegmentTool.description,
    getSegmentTool.inputSchema?.shape ?? {},
    getSegmentTool.execute
);
server.tool(
    exploreSegments.name,
    exploreSegments.description,
    exploreSegments.inputSchema?.shape ?? {},
    exploreSegments.execute
);
server.tool(
    starSegment.name,
    starSegment.description,
    starSegment.inputSchema?.shape ?? {},
    starSegment.execute
);
server.tool(
    getSegmentEffortTool.name, 
    getSegmentEffortTool.description,
    getSegmentEffortTool.inputSchema?.shape ?? {},
    getSegmentEffortTool.execute
);
server.tool(
    listSegmentEffortsTool.name, 
    listSegmentEffortsTool.description,
    listSegmentEffortsTool.inputSchema?.shape ?? {},
    listSegmentEffortsTool.execute
);
server.tool(
    listAthleteRoutesTool.name, 
    listAthleteRoutesTool.description,
    listAthleteRoutesTool.inputSchema?.shape ?? {},
    listAthleteRoutesTool.execute
);
server.tool(
    getRouteTool.name,
    getRouteTool.description,
    getRouteTool.inputSchema?.shape ?? {},
    getRouteTool.execute
);
server.tool(
    exportRouteGpx.name,
    exportRouteGpx.description,
    exportRouteGpx.inputSchema?.shape ?? {},
    exportRouteGpx.execute
);
server.tool(
    exportRouteTcx.name,
    exportRouteTcx.description,
    exportRouteTcx.inputSchema?.shape ?? {},
    exportRouteTcx.execute
);
server.tool(
    getActivityStreamsTool.name,
    getActivityStreamsTool.description,
    getActivityStreamsTool.inputSchema?.shape ?? {},
    getActivityStreamsTool.execute
);

// --- Register get-activity-laps tool (Simplified) ---
server.tool(
    getActivityLapsTool.name, 
    getActivityLapsTool.description,
    getActivityLapsTool.inputSchema?.shape ?? {},
    getActivityLapsTool.execute
);

// --- Register get-athlete-zones tool ---
server.tool(
    getAthleteZonesTool.name, 
    getAthleteZonesTool.description,
    getAthleteZonesTool.inputSchema?.shape ?? {},
    getAthleteZonesTool.execute
);

// --- Register get-athlete-shoes tool ---
server.tool(
    getAthleteShoesTool.name,
    getAthleteShoesTool.description,
    {},
    getAthleteShoesTool.execute
);

// --- Register get-all-activities tool ---
server.tool(
    getAllActivities.name,
    getAllActivities.description,
    getAllActivities.inputSchema?.shape ?? {},
    getAllActivities.execute
);

// --- Register get-activity-photos tool ---
server.tool(
    getActivityPhotosTool.name,
    getActivityPhotosTool.description,
    getActivityPhotosTool.inputSchema?.shape ?? {},
    getActivityPhotosTool.execute
);

// --- Register get-activity-kudoers tool ---
server.tool(
    getActivityKudoersTool.name,
    getActivityKudoersTool.description,
    getActivityKudoersTool.inputSchema?.shape ?? {},
    getActivityKudoersTool.execute
);

// --- Register get-gear tool ---
server.tool(
    getGearTool.name,
    getGearTool.description,
    getGearTool.inputSchema?.shape ?? {},
    getGearTool.execute
);

// --- Register get-server-version tool ---
server.tool(
    getServerVersionTool.name,
    getServerVersionTool.description,
    {},
    getServerVersionTool.execute
);

// --- Register Strava connection tools ---
server.tool(
    connectStravaTool.name,
    connectStravaTool.description,
    connectStravaTool.inputSchema?.shape ?? {},
    connectStravaTool.execute
);
server.tool(
    disconnectStravaTool.name,
    disconnectStravaTool.description,
    {},
    disconnectStravaTool.execute
);
server.tool(
    checkStravaConnectionTool.name,
    checkStravaConnectionTool.description,
    {},
    checkStravaConnectionTool.execute
);

// --- Register segment leaderboard tool ---
server.tool(
    getSegmentLeaderboardTool.name,
    getSegmentLeaderboardTool.description,
    getSegmentLeaderboardTool.inputSchema?.shape ?? {},
    getSegmentLeaderboardTool.execute
);

// --- Register update-athlete-weight tool ---
server.tool(
    updateAthleteWeightTool.name,
    updateAthleteWeightTool.description,
    updateAthleteWeightTool.inputSchema?.shape ?? {},
    updateAthleteWeightTool.execute
);

// --- Register get-activity-comments tool ---
server.tool(
    getActivityCommentsTool.name,
    getActivityCommentsTool.description,
    getActivityCommentsTool.inputSchema?.shape ?? {},
    getActivityCommentsTool.execute
);

// --- Helper Functions ---
// Moving formatDuration to utils or keeping it here if broadly used.
// For now, it's imported by getActivityLaps.ts
export function formatDuration(seconds: number): string {
    if (isNaN(seconds) || seconds < 0) {
        return 'N/A';
    }
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);

    const parts: string[] = [];
    if (hours > 0) {
        parts.push(hours.toString().padStart(2, '0'));
    }
    parts.push(minutes.toString().padStart(2, '0'));
    parts.push(secs.toString().padStart(2, '0'));

    return parts.join(':');
}

// Removed other formatters - they are now local to their respective tools.

// --- Server Startup ---
async function startServer() {
  try {
        console.error(`Starting ${SERVER_NAME} v${serverVersion}...`);
        
        // Load config from ~/.config/strava-mcp/ and merge with env vars
        const config = await loadConfig();
        if (config.accessToken && !process.env.STRAVA_ACCESS_TOKEN) {
            process.env.STRAVA_ACCESS_TOKEN = config.accessToken;
        }
        if (config.refreshToken && !process.env.STRAVA_REFRESH_TOKEN) {
            process.env.STRAVA_REFRESH_TOKEN = config.refreshToken;
        }
        if (config.clientId && !process.env.STRAVA_CLIENT_ID) {
            process.env.STRAVA_CLIENT_ID = config.clientId;
        }
        if (config.clientSecret && !process.env.STRAVA_CLIENT_SECRET) {
            process.env.STRAVA_CLIENT_SECRET = config.clientSecret;
        }
        
    const transport = new StdioServerTransport();
    await server.connect(transport);
        console.error(`${SERVER_NAME} v${serverVersion} connected via Stdio. Tools registered.`);
  } catch (error) {
    console.error("Failed to start server:", describeError(error));
    process.exit(1);
  }
}

startServer();
