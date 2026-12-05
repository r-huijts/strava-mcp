import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import axios, { AxiosError } from "axios";
import {
    exploreSegments,
    isExploreAccessDenied,
    EXTENDED_ACCESS_URL,
} from "../src/tools/exploreSegments.js";
import { stravaApi } from "../src/stravaClient.js";

const athlete = {
    id: 1,
    resource_state: 3,
    username: "rider",
    firstname: "Test",
    lastname: "Rider",
    city: null,
    state: null,
    country: null,
    sex: null,
    premium: false,
    summit: false,
    created_at: "2020-01-01T00:00:00Z",
    updated_at: "2020-01-01T00:00:00Z",
    profile_medium: "https://example.com/medium.jpg",
    profile: "https://example.com/large.jpg",
    measurement_preference: "meters",
};

const explorerResponse = {
    segments: [
        {
            id: 229781,
            name: "Hawk Hill",
            climb_category: 1,
            climb_category_desc: "4",
            avg_grade: 5.7,
            start_latlng: [37.8331, -122.4834],
            end_latlng: [37.8280, -122.4981],
            elev_difference: 152.8,
            distance: 2684.8,
            points: "abc",
            starred: false,
        },
    ],
};

const BOUNDS = "37.82,-122.50,37.84,-122.48";

function axiosErrorWithStatus(status: number, message: string): AxiosError {
    return new AxiosError(
        `Request failed with status code ${status}`,
        "ERR_BAD_REQUEST",
        undefined,
        undefined,
        { status, data: { message }, headers: {}, config: {}, statusText: message } as any
    );
}

/** Mock stravaApi.get: the athlete lookup succeeds, segments/explore does whatever `explore` says. */
function mockStrava(explore: () => Promise<unknown>) {
    return vi.spyOn(stravaApi, "get").mockImplementation((async (url: string) => {
        if (url === "athlete") return { data: athlete };
        if (url === "segments/explore") return explore();
        throw new Error(`unexpected URL in test: ${url}`);
    }) as any);
}

describe("explore-segments tool", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
        // A 401 makes handleApiError try a token refresh; never let that reach the network.
        vi.spyOn(axios, "post").mockRejectedValue(new Error("no network in tests"));
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([403, 401])(
        "explains that Extended Access is required when Strava answers %i",
        async (status) => {
            mockStrava(() => Promise.reject(axiosErrorWithStatus(status, "Authorization Error")));

            const result = await exploreSegments.execute({ bounds: BOUNDS });

            expect(result.isError).toBe(true);
            const text = result.content[0].text;
            expect(text).toContain("Extended Access");
            expect(text).toContain(EXTENDED_ACCESS_URL);
            expect(text).not.toContain("API Error");
        }
    );

    it("keeps the current behaviour for other API errors", async () => {
        mockStrava(() => Promise.reject(axiosErrorWithStatus(500, "Internal Server Error")));

        const result = await exploreSegments.execute({ bounds: BOUNDS });

        expect(result.isError).toBe(true);
        const text = result.content[0].text;
        expect(text).toContain("❌ API Error:");
        expect(text).toContain("(500)");
        expect(text).not.toContain("Extended Access");
    });

    it("does not blame Extended Access when the athlete lookup is refused", async () => {
        vi.spyOn(stravaApi, "get").mockRejectedValue(axiosErrorWithStatus(403, "Authorization Error"));

        const result = await exploreSegments.execute({ bounds: BOUNDS });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("❌ API Error:");
        expect(result.content[0].text).not.toContain("Extended Access");
    });

    it("still lists segments when the call succeeds", async () => {
        mockStrava(() => Promise.resolve({ data: explorerResponse }));

        const result = await exploreSegments.execute({ bounds: BOUNDS, activityType: "riding" });

        expect(result.isError).toBeFalsy();
        expect(result.content[0].text).toContain("Hawk Hill");
    });

    it("mentions the Extended Access requirement in the tool description", () => {
        expect(exploreSegments.description).toContain("Extended Access");
    });
});

describe("isExploreAccessDenied", () => {
    it.each([
        ["Strava API Error in exploreSegments with bounds 1,2,3,4 (403): Authorization Error", true],
        ["Strava API Error in exploreSegments with bounds 1,2,3,4 (401): Authorization Error", true],
        ["Strava API Error in exploreSegments with bounds 1,2,3,4 (404): Record Not Found", false],
        ["Strava API Error in exploreSegments with bounds 1,2,3,4 (429): Rate Limit Exceeded", false],
        ["SUBSCRIPTION_REQUIRED: Access to this feature requires a Strava subscription.", false],
    ])("%s -> %s", (message, expected) => {
        expect(isExploreAccessDenied(new Error(message))).toBe(expected);
    });

    it("ignores values that are not errors", () => {
        expect(isExploreAccessDenied("(403): nope")).toBe(false);
        expect(isExploreAccessDenied(undefined)).toBe(false);
    });
});
