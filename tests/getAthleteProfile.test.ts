import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAthleteProfile } from "../src/tools/getAthleteProfile.js";
import { stravaApi } from "../src/stravaClient.js";

const baseAthleteResponse = {
    id: 12345,
    resource_state: 3,
    username: "cyclist",
    firstname: "Jane",
    lastname: "Doe",
    city: "Boulder",
    state: "CO",
    country: "US",
    sex: "F" as const,
    premium: true,
    summit: true,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-02T00:00:00Z",
    profile_medium: "https://example.com/medium.jpg",
    profile: "https://example.com/profile.jpg",
    weight: 65,
    measurement_preference: "meters" as const,
};

describe("get-athlete-profile tool", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
    });

    it("displays FTP in watts when ftp is set", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({
            data: {
                ...baseAthleteResponse,
                ftp: 250,
            },
        } as any);

        const result = await getAthleteProfile.execute();

        expect(result.isError).toBeUndefined();
        const text = result.content[0].text;
        expect(text).toContain("Weight: 65 kg\n   - FTP: 250 W");
    });

    it("displays FTP: N/A when ftp is null", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({
            data: {
                ...baseAthleteResponse,
                ftp: null,
            },
        } as any);

        const result = await getAthleteProfile.execute();

        expect(result.isError).toBeUndefined();
        const text = result.content[0].text;
        expect(text).toContain("Weight: 65 kg\n   - FTP: N/A");
    });

    it("displays FTP: N/A when ftp is omitted", async () => {
        vi.spyOn(stravaApi, "get").mockResolvedValue({
            data: baseAthleteResponse,
        } as any);

        const result = await getAthleteProfile.execute();

        expect(result.isError).toBeUndefined();
        const text = result.content[0].text;
        expect(text).toContain("Weight: 65 kg\n   - FTP: N/A");
    });
});
