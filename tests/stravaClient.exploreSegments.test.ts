import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import axios, { AxiosError } from "axios";

// The token refresh reads credentials and writes new tokens to the user's config file;
// keep both in memory so the test never touches disk.
vi.mock("../src/config.js", () => ({
    loadConfig: vi.fn(async () => ({
        clientId: "client-id",
        clientSecret: "client-secret",
        refreshToken: "old-refresh-token",
    })),
    updateTokens: vi.fn(async (accessToken: string, refreshToken: string) => {
        process.env.STRAVA_ACCESS_TOKEN = accessToken;
        process.env.STRAVA_REFRESH_TOKEN = refreshToken;
    }),
}));

import { exploreSegments, stravaApi } from "../src/stravaClient.js";

const BOUNDS = "37.82,-122.50,37.84,-122.48";

const explorerResponse = {
    segments: [
        {
            id: 229781,
            name: "Hawk Hill",
            climb_category: 1,
            climb_category_desc: "4",
            avg_grade: 5.7,
            start_latlng: [37.8331, -122.4834],
            end_latlng: [37.828, -122.4981],
            elev_difference: 152.8,
            distance: 2684.8,
            points: "abc",
        },
    ],
};

function unauthorized(): AxiosError {
    return new AxiosError(
        "Request failed with status code 401",
        "ERR_BAD_REQUEST",
        undefined,
        undefined,
        { status: 401, data: { message: "Authorization Error" }, headers: {}, config: {}, statusText: "Unauthorized" } as any
    );
}

describe("stravaClient.exploreSegments token refresh", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "expired-token";
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(axios, "post").mockResolvedValue({
            data: { access_token: "fresh-token", refresh_token: "new-refresh-token", expires_at: 9999999999 },
        } as any);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("keeps activityType, minCat and maxCat when it retries after a refresh", async () => {
        const getSpy = vi
            .spyOn(stravaApi, "get")
            .mockRejectedValueOnce(unauthorized())
            .mockResolvedValueOnce({ data: explorerResponse } as any);

        const result = await exploreSegments("expired-token", BOUNDS, "riding", 2, 4);

        expect(result.segments[0].name).toBe("Hawk Hill");
        expect(getSpy).toHaveBeenCalledTimes(2);

        const [firstUrl, firstOptions] = getSpy.mock.calls[0] as [string, any];
        const [retryUrl, retryOptions] = getSpy.mock.calls[1] as [string, any];
        expect(firstUrl).toBe("segments/explore");
        expect(retryUrl).toBe("segments/explore");
        // The retry asks for exactly what the first call asked for, with the new token.
        expect(retryOptions.params).toEqual(firstOptions.params);
        expect(retryOptions.params).toEqual({ bounds: BOUNDS, activity_type: "riding", min_cat: 2, max_cat: 4 });
        expect(retryOptions.headers.Authorization).toBe("Bearer fresh-token");
    });

    it("does not add category filters on retry when none were given", async () => {
        const getSpy = vi
            .spyOn(stravaApi, "get")
            .mockRejectedValueOnce(unauthorized())
            .mockResolvedValueOnce({ data: explorerResponse } as any);

        await exploreSegments("expired-token", BOUNDS, "running");

        const [, retryOptions] = getSpy.mock.calls[1] as [string, any];
        expect(retryOptions.params).toEqual({ bounds: BOUNDS, activity_type: "running" });
    });
});
