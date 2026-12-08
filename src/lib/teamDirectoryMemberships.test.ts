import { mergeTeamDirectoryMemberships } from "@/lib/teamDirectoryMemberships";

describe("live team directory", () => {
  it("does not resurrect a removed login through its tablet roster row", () => {
    const merged = mergeTeamDirectoryMemberships(
      [{ id: "active", email: "active@example.com", role: "kitchen_staff" }],
      [],
      [
        { id: "old-roster", linked_profile_id: "removed", email: "active@example.com", departments: ["kitchen"] },
        { id: "tablet-only", linked_profile_id: null, email: null, departments: ["cleaning"] },
      ],
    );

    expect(merged.profiles.map((profile) => profile.id)).toEqual(["active", "staff-member:tablet-only"]);
    expect(merged.directoryIdentity.has("old-roster")).toBe(false);
  });
});
