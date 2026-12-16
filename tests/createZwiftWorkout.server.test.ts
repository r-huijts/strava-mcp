import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";

// Starts the real server, as in toolAnnotations.test.ts, to check that the tool
// is registered with the whole WorkoutSchema and not only its shape: unknown
// fields and message timing are checked before the tool runs.

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("create-zwift-workout through the MCP server", () => {
    let home: string;
    let client: Client | undefined;

    beforeAll(async () => {
        // An empty home folder, so the server does not load a real ~/.config/strava-mcp/config.json.
        home = mkdtempSync(path.join(tmpdir(), "strava-mcp-zwift-"));
        const transport = new StdioClientTransport({
            command: process.execPath,
            args: ["--import", "tsx", "src/server.ts"],
            cwd: projectRoot,
            env: { ...getDefaultEnvironment(), HOME: home, USERPROFILE: home },
            stderr: "pipe",
        });
        client = new Client({ name: "create-zwift-workout-test", version: "0.0.0" });
        await client.connect(transport);
    }, 60_000);

    afterAll(async () => {
        await client?.close();
        rmSync(home, { recursive: true, force: true });
    });

    const call = (segments: unknown[]) =>
        client!.callTool({ name: "create-zwift-workout", arguments: { name: "Test", sport: "bike", segments } });

    it("creates the workout without a Strava connection", async () => {
        const result = await call([{ type: "steady", duration: 600, power: 0.7 }]);

        expect(result.isError).toBeFalsy();
        expect((result.content as { text: string }[])[1].text).toContain('<SteadyState Duration="600" Power="0.7"/>');
    });

    it("rejects an unknown field and a message after the end of its block", async () => {
        const unknown = await call([{ type: "steady", duration: 60, power: 1, message: [{ timeOffset: 5, message: "go" }] }]);
        expect(unknown.isError).toBe(true);
        expect(JSON.stringify(unknown.content)).toContain('Unrecognized key: \\"message\\"');

        const late = await call([{ type: "steady", duration: 60, power: 1, messages: [{ timeOffset: 60, message: "go" }] }]);
        expect(late.isError).toBe(true);
        expect(JSON.stringify(late.content)).toContain("Message 1 of block 1 (steady) is at 60 seconds");
    });
});
