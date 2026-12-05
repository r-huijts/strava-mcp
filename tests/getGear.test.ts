import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getGearTool } from "../src/tools/getGear.js";
import { getGearById, stravaApi } from "../src/stravaClient.js";

const mockBike = {
    id: "b12345",
    resource_state: 3,
    primary: false,
    name: "Race bike",
    distance: 388206,
    brand_name: "BMC",
    model_name: "Teammachine",
    frame_type: 3,
    description: "My Bike.",
};

const mockShoes = {
    id: "g67890",
    resource_state: 3,
    primary: true,
    name: "Pegasus 40",
    distance: 12345,
    brand_name: "Nike",
    model_name: "Pegasus 40",
    frame_type: null,
    description: null,
    retired: true,
};

function stravaHttpError(status: number, message: string): AxiosError {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", config, null, {
        status,
        statusText: message,
        data: { message },
        headers: {},
        config,
    });
}

describe("getGearById client", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("fetches gear by ID", async () => {
        const getSpy = vi.spyOn(stravaApi, "get").mockResolvedValue({ data: mockBike } as any);

        const result = await getGearById("test-token", "b12345");

        expect(result).toEqual(mockBike);
        expect(getSpy).toHaveBeenCalledWith(
            "gear/b12345",
            expect.objectContaining({ headers: { Authorization: "Bearer test-token" } })
        );
    });

    it("keeps the gear ID inside a single path segment", async () => {
        const getSpy = vi.spyOn(stravaApi, "get").mockResolvedValue({ data: mockBike } as any);

        await getGearById("test-token", "b1/../athlete");

        expect(getSpy).toHaveBeenCalledWith("gear/b1%2F..%2Fathlete", expect.anything());
    });

    it("rejects invalid response data", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({ data: { id: "b12345", name: "Missing fields" } } as any);

        await expect(getGearById("test-token", "b12345")).rejects.toThrow("Invalid data format");
    });

    it("requires a gear ID", async () => {
        await expect(getGearById("test-token", "")).rejects.toThrow("Gear ID is required");
    });

    it("reports the HTTP status when Strava returns an error", async () => {
        vi.spyOn(stravaApi, "get").mockRejectedValue(stravaHttpError(404, "Record Not Found"));

        await expect(getGearById("test-token", "b99999")).rejects.toThrow("(404): Record Not Found");
    });
});

describe("get-gear tool", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
    });

    it("accepts bike and shoe IDs and trims whitespace", () => {
        expect(getGearTool.inputSchema.parse({ gearId: " b12345 " })).toEqual({ gearId: "b12345" });
        expect(getGearTool.inputSchema.parse({ gearId: "g67890" })).toEqual({ gearId: "g67890" });
    });

    it.each(["", "12345", "b12/../athlete", "bike"])("rejects malformed gear ID %j", (gearId) => {
        expect(getGearTool.inputSchema.safeParse({ gearId }).success).toBe(false);
    });

    it("returns config error when token is missing", async () => {
        delete process.env.STRAVA_ACCESS_TOKEN;

        const result = await getGearTool.execute({ gearId: "b12345" });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Missing Strava access token");
    });

    it("summarizes a bike", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({ data: mockBike } as any);

        const result = await getGearTool.execute({ gearId: "b12345" });
        const text = result.content[0].text;

        expect(result.isError).toBeUndefined();
        expect(text).toContain("Race bike** (ID: b12345)");
        expect(text).toContain("Type: Bike");
        expect(text).toContain("Brand / Model: BMC Teammachine");
        expect(text).toContain("Frame Type: Road");
        expect(text).toContain("Distance: 388.21 km");
        expect(text).toContain("Primary: No");
        expect(text).toContain("Description: My Bike.");
    });

    it("summarizes shoes and skips bike-only and empty fields", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({ data: mockShoes } as any);

        const result = await getGearTool.execute({ gearId: "g67890" });
        const text = result.content[0].text;

        expect(result.isError).toBeUndefined();
        expect(text).toContain("Type: Shoes");
        expect(text).toContain("Distance: 12.35 km");
        expect(text).toContain("Primary: Yes");
        expect(text).toContain("Retired: Yes");
        expect(text).not.toContain("Frame Type");
        expect(text).not.toContain("Description");
    });

    it("labels an unrecognised frame type with its raw value", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({ data: { ...mockBike, frame_type: 9 } } as any);

        const result = await getGearTool.execute({ gearId: "b12345" });

        expect(result.content[0].text).toContain("Frame Type: Unknown (9)");
    });

    it("reports missing gear clearly", async () => {
        vi.spyOn(stravaApi, "get").mockRejectedValue(stravaHttpError(404, "Record Not Found"));

        const result = await getGearTool.execute({ gearId: "b99999" });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Gear with ID b99999 not found");
    });

    it("passes other API errors through", async () => {
        vi.spyOn(stravaApi, "get").mockRejectedValue(stravaHttpError(500, "Internal Server Error"));

        const result = await getGearTool.execute({ gearId: "b12345" });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("unexpected error");
        expect(result.content[0].text).toContain("(500)");
    });
});
