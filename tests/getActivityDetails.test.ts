import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActivityDetailsTool } from "../src/tools/getActivityDetails.js";
import { getActivityById } from "../src/stravaClient.js";

vi.mock("../src/stravaClient.js", () => ({
    getActivityById: vi.fn(),
}));

const baseActivity = {
    id: 12345,
    id_str: "12345",
    name: "Morning Ride",
    type: "Ride",
    sport_type: "Ride",
    start_date_local: "2026-12-01T07:00:00Z",
    moving_time: 3600,
    elapsed_time: 3700,
    distance: 30000,
    description: null,
};

describe("get-activity-details tool", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.STRAVA_ACCESS_TOKEN = "test-token";
    });

    it("shows the gear ID so it can be passed to get-gear", async () => {
        vi.mocked(getActivityById).mockResolvedValue({
            ...baseActivity,
            gear_id: "b12345",
            gear: { id: "b12345", resource_state: 2, primary: true, name: "Race bike", distance: 388206 },
        } as any);

        const result = await getActivityDetailsTool.execute({ activityId: "12345" });

        expect(result.content[0].text).toContain("Gear: Race bike (ID: b12345)");
    });

    it("omits the gear line when the activity has no gear", async () => {
        vi.mocked(getActivityById).mockResolvedValue({ ...baseActivity, gear_id: null, gear: null } as any);

        const result = await getActivityDetailsTool.execute({ activityId: "12345" });

        expect(result.content[0].text).not.toContain("Gear:");
    });
});
