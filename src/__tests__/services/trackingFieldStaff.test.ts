jest.mock("@/services/driverService", () => ({ getAllFieldStaff: jest.fn() }));

beforeEach(() => { jest.resetModules(); jest.clearAllMocks(); });

test("the board, map and presence list share one roster request", async () => {
  const { getTrackingFieldStaff } = await import("@/services/trackingFieldStaff");
  const lookup = jest.mocked((await import("@/services/driverService")).getAllFieldStaff);
  lookup.mockResolvedValue([]);
  const calls = Array.from({ length: 3 }, () => getTrackingFieldStaff("company-a"));
  expect(calls[0]).toBe(calls[1]);
  await Promise.all(calls);
  expect(lookup).toHaveBeenCalledTimes(1);
  await getTrackingFieldStaff("company-b");
  expect(lookup).toHaveBeenLastCalledWith("company-b");
  expect(lookup).toHaveBeenCalledTimes(2);
});

test("a rejected roster lookup is retried rather than cached", async () => {
  const { getTrackingFieldStaff } = await import("@/services/trackingFieldStaff");
  const lookup = jest.mocked((await import("@/services/driverService")).getAllFieldStaff);
  lookup.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
  await expect(getTrackingFieldStaff("company-a")).rejects.toThrow("offline");
  await expect(getTrackingFieldStaff("company-a")).resolves.toEqual([]);
  expect(lookup).toHaveBeenCalledTimes(2);
});
