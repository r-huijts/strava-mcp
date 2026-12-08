import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Tool, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";

// Starts the real server and checks the annotations a client gets from tools/list.
// The server runs in a child process because importing src/server.ts here would
// connect it to this process's stdin and stdout.

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Every tool that changes something, with the annotations it must declare.
// All other tools must be read-only.
const WRITE_TOOLS: Record<string, ToolAnnotations> = {
    "update-athlete-weight": { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    "star-segment": { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    "export-route-gpx": { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    "export-route-tcx": { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    "connect-strava": { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    "disconnect-strava": { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
};

// The only tools that do not call the Strava API.
const OFFLINE_TOOLS = ["disconnect-strava", "get-server-version"];

describe("tool annotations", () => {
    let home: string;
    let client: Client | undefined;
    let tools: Tool[] = [];

    beforeAll(async () => {
        // An empty home folder, so the server does not load a real ~/.config/strava-mcp/config.json.
        home = mkdtempSync(path.join(tmpdir(), "strava-mcp-annotations-"));

        const transport = new StdioClientTransport({
            command: process.execPath,
            args: ["--import", "tsx", "src/server.ts"],
            cwd: projectRoot,
            env: { ...getDefaultEnvironment(), HOME: home, USERPROFILE: home },
            stderr: "pipe",
        });
        let serverLog = "";
        transport.stderr?.on("data", (chunk) => {
            serverLog += chunk;
        });

        client = new Client({ name: "tool-annotations-test", version: "0.0.0" });
        try {
            await client.connect(transport);
            ({ tools } = await client.listTools());
        } catch (error) {
            throw new Error(`Could not list the server's tools: ${error}\nServer output:\n${serverLog}`);
        }
    }, 60_000);

    afterAll(async () => {
        await client?.close();
        rmSync(home, { recursive: true, force: true });
    });

    function annotationsOf(name: string): ToolAnnotations | undefined {
        const tool = tools.find((t) => t.name === name);
        expect(tool, `tool ${name} is registered`).toBeDefined();
        return tool?.annotations;
    }

    it("sets readOnlyHint and openWorldHint on every tool", () => {
        expect(tools.length).toBeGreaterThan(0);
        for (const tool of tools) {
            expect(typeof tool.annotations?.readOnlyHint, `${tool.name} readOnlyHint`).toBe("boolean");
            expect(typeof tool.annotations?.openWorldHint, `${tool.name} openWorldHint`).toBe("boolean");
        }
    });

    it("marks exactly the tools that change something as not read-only", () => {
        const writeTools = tools
            .filter((t) => t.annotations?.readOnlyHint === false)
            .map((t) => t.name)
            .sort();
        expect(writeTools).toEqual(Object.keys(WRITE_TOOLS).sort());
    });

    it.each(Object.entries(WRITE_TOOLS))("declares what %s changes", (name, expected) => {
        expect(annotationsOf(name)).toEqual(expected);
    });

    it("marks only the tools that stay local as not calling Strava", () => {
        const offline = tools
            .filter((t) => t.annotations?.openWorldHint === false)
            .map((t) => t.name)
            .sort();
        expect(offline).toEqual(OFFLINE_TOOLS);
    });
});
