import { mkdtempSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Point os.homedir() at a throwaway folder, so the test never reads or writes
// the real ~/.config/strava-mcp.
const fakeHome = mkdtempSync(path.join(os.tmpdir(), "strava-mcp-home-"));

vi.mock("os", async () => {
    const actual = await vi.importActual<typeof import("node:os")>("node:os");
    return { ...actual, default: { ...actual, homedir: () => fakeHome } };
});

const CONFIG_DIR = path.join(fakeHome, ".config", "strava-mcp");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");
const isWindows = process.platform === "win32";

let configModule: typeof import("../src/config.js");

async function modeOf(target: string): Promise<number> {
    return (await fs.stat(target)).mode & 0o777;
}

beforeAll(async () => {
    configModule = await import("../src/config.js");
});

afterAll(async () => {
    await fs.rm(fakeHome, { recursive: true, force: true });
});

describe("config file permissions", () => {
    it("creates the config folder and file owner-only", async () => {
        await configModule.saveConfig({ clientId: "12345", clientSecret: "s3cret" });

        if (isWindows) {
            // Windows has no POSIX modes; the write only has to succeed.
            const written = JSON.parse(await fs.readFile(CONFIG_FILE, "utf-8"));
            expect(written).toMatchObject({ clientId: "12345", clientSecret: "s3cret" });
            return;
        }

        expect(await modeOf(CONFIG_DIR)).toBe(0o700);
        expect(await modeOf(CONFIG_FILE)).toBe(0o600);
    });

    it("tightens a config folder left readable by an earlier version", async () => {
        await fs.chmod(CONFIG_DIR, 0o755);
        await configModule.saveConfig({ clientId: "12345" });

        if (isWindows) {
            return;
        }

        expect(await modeOf(CONFIG_DIR)).toBe(0o700);
    });

    it("tightens a config file left readable by an earlier version", async () => {
        await fs.chmod(CONFIG_FILE, 0o644);
        await configModule.saveConfig({ accessToken: "access-token" });

        if (isWindows) {
            return;
        }

        expect(await modeOf(CONFIG_FILE)).toBe(0o600);
        const written = JSON.parse(await fs.readFile(CONFIG_FILE, "utf-8"));
        expect(written).toMatchObject({ accessToken: "access-token", clientId: "12345" });
    });

    it("keeps the file owner-only when it clears the client credentials", async () => {
        await fs.chmod(CONFIG_FILE, 0o644);
        await configModule.clearClientCredentials();

        if (isWindows) {
            return;
        }

        expect(await modeOf(CONFIG_FILE)).toBe(0o600);
        const written = JSON.parse(await fs.readFile(CONFIG_FILE, "utf-8"));
        expect(written.clientId).toBeUndefined();
        expect(written.clientSecret).toBeUndefined();
        expect(written.accessToken).toBe("access-token");
    });
});
