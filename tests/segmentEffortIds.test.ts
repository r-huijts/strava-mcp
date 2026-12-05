import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseSegmentEffortJson, parseSegmentEffortResponse } from "../src/ids.js";
import { getSegmentEffort, listSegmentEfforts, stravaApi } from "../src/stravaClient.js";
import { getSegmentEffortTool } from "../src/tools/getSegmentEffort.js";
import { listSegmentEffortsTool } from "../src/tools/listSegmentEfforts.js";

// 19-digit effort id. JSON.parse rounds ...5160 to ...5000.
const EFFORT_ID = "2812345678901235160";
const ROUNDED_EFFORT_ID = "2812345678901235000";
// Same class of id on the nested activity. It has id_str, so it must stay a number.
const ACTIVITY_ID = "9223372036854775807";
const ROUNDED_ACTIVITY_ID = "9223372036854776000";

const effortJson = (effortId: string) => `{
    "id": ${effortId},
    "activity": { "id": ${ACTIVITY_ID}, "id_str": "${ACTIVITY_ID}" },
    "athlete": { "id": 42, "id_str": "42", "resource_state": 1 },
    "segment": {
        "id": 999,
        "name": "Hawk Hill",
        "activity_type": "Ride",
        "distance": 1000.5,
        "average_grade": 5.5,
        "maximum_grade": 12.2
    },
    "name": "Hawk Hill ${EFFORT_ID}",
    "elapsed_time": 300,
    "moving_time": 280,
    "start_date": "2024-06-01T10:00:00Z",
    "start_date_local": "2024-06-01T12:00:00Z",
    "distance": 1000.5,
    "average_heartrate": 150.5,
    "kom_rank": null,
    "pr_rank": null,
    "hidden": false
}`;

function transformFrom(config: { transformResponse?: unknown } | undefined): (data: unknown) => unknown {
    const transform = config?.transformResponse;
    const fn = Array.isArray(transform) ? transform[0] : transform;
    if (typeof fn !== "function") {
        throw new Error("segment effort request is missing transformResponse");
    }
    return fn as (data: unknown) => unknown;
}

describe("parseSegmentEffortJson", () => {
    it("keeps a 19-digit effort id that JSON.parse would round", () => {
        const raw = effortJson(EFFORT_ID);

        expect(String(JSON.parse(raw).id)).toBe(ROUNDED_EFFORT_ID);

        const parsed = parseSegmentEffortJson(raw) as {
            id: string;
            name: string;
            distance: number;
            average_heartrate: number;
            segment: { id: number };
            activity: { id: number; id_str: string };
        };

        expect(parsed.id).toBe(EFFORT_ID);
        expect(parsed.name).toBe(`Hawk Hill ${EFFORT_ID}`);
        expect(parsed.distance).toBe(1000.5);
        expect(parsed.average_heartrate).toBe(150.5);
        expect(parsed.segment.id).toBe(999);
        // Nested activity id has no lossless field of its own beyond id_str, and stays a number.
        expect(parsed.activity.id).toBe(Number(ACTIVITY_ID));
        expect(String(parsed.activity.id)).toBe(ROUNDED_ACTIVITY_ID);
        expect(parsed.activity.id_str).toBe(ACTIVITY_ID);
    });

    it("keeps every effort id in a list, including a small one", () => {
        const raw = `[${effortJson(EFFORT_ID)},${effortJson("351160")}]`;
        const parsed = parseSegmentEffortJson(raw) as Array<{ id: string }>;

        expect(parsed.map((effort) => effort.id)).toEqual([EFFORT_ID, "351160"]);
    });

    it("leaves an effort id that is already a string", () => {
        const quoted = effortJson("1").replace('"id": 1', `"id": "${EFFORT_ID}"`);

        expect((parseSegmentEffortJson(quoted) as { id: string }).id).toBe(EFFORT_ID);
    });

    it("returns non-JSON error bodies unchanged", () => {
        expect(parseSegmentEffortResponse("<html>nope</html>")).toBe("<html>nope</html>");
        expect(parseSegmentEffortResponse({ message: "Record Not Found" })).toEqual({ message: "Record Not Found" });
    });
});

describe("segment effort client", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("requests one effort by its exact id and parses the raw body", async () => {
        const raw = effortJson(EFFORT_ID);
        const get = vi.spyOn(stravaApi, "get").mockResolvedValue({ data: raw } as any);

        const effort = await getSegmentEffort("test-token", EFFORT_ID);

        expect(get).toHaveBeenCalledWith(
            `segment_efforts/${EFFORT_ID}`,
            expect.objectContaining({
                headers: { Authorization: "Bearer test-token" },
                responseType: "text",
            })
        );
        expect(transformFrom(get.mock.calls[0]?.[1])(raw)).toMatchObject({ id: EFFORT_ID });
        expect(effort.id).toBe(EFFORT_ID);
        expect(effort.activity.id_str).toBe(ACTIVITY_ID);
    });

    it("keeps the exact id when axios parses the raw body itself", async () => {
        const raw = effortJson(EFFORT_ID);
        const originalAdapter = stravaApi.defaults.adapter;
        stravaApi.defaults.adapter = async (config) => ({
            data: raw,
            status: 200,
            statusText: "OK",
            headers: {},
            config,
        });

        try {
            const effort = await getSegmentEffort("test-token", EFFORT_ID);
            expect(effort.id).toBe(EFFORT_ID);
        } finally {
            stravaApi.defaults.adapter = originalAdapter;
        }
    });

    it("parses a list of efforts without rounding ids", async () => {
        const raw = `[${effortJson(EFFORT_ID)}]`;
        const get = vi.spyOn(stravaApi, "get").mockResolvedValue({ data: raw } as any);

        const efforts = await listSegmentEfforts("test-token", 999, { perPage: 30 });

        expect(get.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
            params: { segment_id: 999, per_page: 30 },
            responseType: "text",
        }));
        expect(transformFrom(get.mock.calls[0]?.[1])(raw)).toMatchObject([{ id: EFFORT_ID }]);
        expect(efforts[0].id).toBe(EFFORT_ID);
    });
});

describe("get-segment-effort tool", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        delete process.env.STRAVA_ACCESS_TOKEN;
    });

    it("accepts the exact id string and a safe number, and rejects a rounded number", () => {
        expect(getSegmentEffortTool.inputSchema.parse({ effortId: EFFORT_ID })).toEqual({ effortId: EFFORT_ID });
        expect(getSegmentEffortTool.inputSchema.parse({ effortId: 351160 })).toEqual({ effortId: "351160" });
        expect(getSegmentEffortTool.inputSchema.safeParse({ effortId: Number(EFFORT_ID) }).success).toBe(false);
    });

    it("returns a config error when the token is missing", async () => {
        delete process.env.STRAVA_ACCESS_TOKEN;

        const result = await getSegmentEffortTool.execute({ effortId: EFFORT_ID });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Missing Strava access token");
    });

    it("prints the exact effort id from a raw response", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({ data: effortJson(EFFORT_ID) } as any);

        const result = await getSegmentEffortTool.execute({ effortId: EFFORT_ID });
        const text = result.content[0].text;

        expect(result.isError).toBeUndefined();
        expect(text).toContain(`Hawk Hill ${EFFORT_ID}`);
        expect(text).toContain(`(ID: ${EFFORT_ID})`);
        expect(text).not.toContain(ROUNDED_EFFORT_ID);
        expect(text).toContain(`Activity ID: ${ACTIVITY_ID}`);
    });
});

describe("list-segment-efforts tool", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        delete process.env.STRAVA_ACCESS_TOKEN;
    });

    it("shows the exact effort id so it can be passed back", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({ data: `[${effortJson(EFFORT_ID)}]` } as any);

        const result = await listSegmentEffortsTool.execute({ segmentId: 999, perPage: 30 });
        const text = result.content[0].text;

        expect(text).toContain(`Effort ID: ${EFFORT_ID}`);
        expect(text).not.toContain(ROUNDED_EFFORT_ID);
    });
});
