import fs from 'fs/promises';
import path from 'path';
import os from 'os';

// Config file location: ~/.config/strava-mcp/config.json
const CONFIG_DIR = path.join(os.homedir(), '.config', 'strava-mcp');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

// The config file holds the Strava client secret and the access and refresh
// tokens, so only the owner may read it. `mkdir` and `writeFile` apply `mode`
// only to what they create, which is why both are followed by a chmod that
// also covers a file or folder left behind by an earlier version.
const CONFIG_DIR_MODE = 0o700;
const CONFIG_FILE_MODE = 0o600;

export interface StravaConfig {
    clientId?: string;
    clientSecret?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
}

/**
 * Ensures the config directory exists
 */
async function ensureConfigDir(): Promise<void> {
    try {
        await fs.mkdir(CONFIG_DIR, { recursive: true, mode: CONFIG_DIR_MODE });
    } catch (error) {
        // Directory might already exist, that's fine
    }
    try {
        // `mode` above only applies when the folder is created, so a folder
        // created by an earlier version keeps its old permissions without this.
        await fs.chmod(CONFIG_DIR, CONFIG_DIR_MODE);
    } catch {
        // Not fatal: the config file itself is still written owner-only.
    }
}

/**
 * Loads config from the JSON file
 */
async function loadConfigFile(): Promise<StravaConfig> {
    try {
        const content = await fs.readFile(CONFIG_FILE, 'utf-8');
        return JSON.parse(content) as StravaConfig;
    } catch {
        return {};
    }
}

/**
 * Writes the config file so that only the current user can read it.
 */
async function writeConfigFile(config: StravaConfig): Promise<void> {
    await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), {
        encoding: 'utf-8',
        mode: CONFIG_FILE_MODE,
    });
    // `mode` above only applies when the file is created, so a file written by
    // an earlier version keeps its old permissions without this.
    await fs.chmod(CONFIG_FILE, CONFIG_FILE_MODE);
}

/**
 * Saves config to the JSON file
 */
export async function saveConfig(config: StravaConfig): Promise<void> {
    await ensureConfigDir();
    
    // Merge with existing config
    const existing = await loadConfigFile();
    const merged = { ...existing, ...config };
    
    await writeConfigFile(merged);
}

/**
 * Loads Strava configuration from multiple sources.
 * Priority (highest to lowest):
 * 1. Environment variables
 * 2. ~/.config/strava-mcp/config.json
 * 3. Local .env file (handled by dotenv in server.ts)
 */
export async function loadConfig(): Promise<StravaConfig> {
    // Load from config file first
    const fileConfig = await loadConfigFile();
    
    // Environment variables take priority
    const config: StravaConfig = {
        clientId: process.env.STRAVA_CLIENT_ID || fileConfig.clientId,
        clientSecret: process.env.STRAVA_CLIENT_SECRET || fileConfig.clientSecret,
        accessToken: process.env.STRAVA_ACCESS_TOKEN || fileConfig.accessToken,
        refreshToken: process.env.STRAVA_REFRESH_TOKEN || fileConfig.refreshToken,
        expiresAt: fileConfig.expiresAt,
    };
    
    return config;
}

/**
 * Updates tokens in both the config file and process.env
 */
export async function updateTokens(accessToken: string, refreshToken: string, expiresAt?: number): Promise<void> {
    // Update process.env for current session
    process.env.STRAVA_ACCESS_TOKEN = accessToken;
    process.env.STRAVA_REFRESH_TOKEN = refreshToken;
    
    // Save to config file for persistence
    await saveConfig({
        accessToken,
        refreshToken,
        expiresAt,
    });
}

/**
 * Saves client credentials to the config file
 */
export async function saveClientCredentials(clientId: string, clientSecret: string): Promise<void> {
    await saveConfig({
        clientId,
        clientSecret,
    });
}

/**
 * Checks if we have the minimum required config for authentication
 */
export function hasClientCredentials(config: StravaConfig): boolean {
    return !!(config.clientId && config.clientSecret);
}

/**
 * Checks if we have valid tokens
 */
export function hasValidTokens(config: StravaConfig): boolean {
    return !!(config.accessToken && config.refreshToken);
}

/**
 * Gets the config file path (useful for display to users)
 */
export function getConfigPath(): string {
    return CONFIG_FILE;
}

/**
 * Clears all stored config (useful for logout/reset)
 */
export async function clearConfig(): Promise<void> {
    try {
        await fs.unlink(CONFIG_FILE);
    } catch {
        // File might not exist, that's fine
    }
}

/**
 * Clears only client credentials (clientId/clientSecret) while preserving tokens
 */
export async function clearClientCredentials(): Promise<void> {
    try {
        const existing = await loadConfigFile();
        delete existing.clientId;
        delete existing.clientSecret;
        await ensureConfigDir();
        await writeConfigFile(existing);
    } catch {
        // loadConfigFile handles missing/corrupted files internally (returns {}),
        // so this catch only covers writeFile failures (e.g. permission issues).
        // In that case, old credentials remain in config.json
        // the user will need to manually delete the file or fix permissions.
    }
}
