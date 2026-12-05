import { describe, expect, it } from "vitest";
import { canDeleteGroup, canLeaveGroup } from "./group-actions";

const group = { is_group: true, created_by: "owner-1" };

describe("group deletion", () => {
  it("allows only the current owner to delete a group", () => {
    expect(canDeleteGroup(group, "owner-1")).toBe(true);
    expect(canDeleteGroup(group, "member-2")).toBe(false);
  });

  it("does not allow deleting a direct message as a group", () => {
    expect(canDeleteGroup({ is_group: false, created_by: "owner-1" }, "owner-1")).toBe(false);
  });

  it("moves deletion rights to the new owner after ownership handoff", () => {
    const transferredGroup = { is_group: true, created_by: "member-2" };
    expect(canDeleteGroup(transferredGroup, "member-2")).toBe(true);
    expect(canDeleteGroup(transferredGroup, "owner-1")).toBe(false);
  });
});

describe("group leaving", () => {
  it("allows a non-owner to leave without another accepted member", () => {
    expect(canLeaveGroup({ isOwner: false, otherAcceptedMembers: 0 })).toBe(true);
  });

  it("allows an owner to leave when one accepted member can take over", () => {
    expect(canLeaveGroup({ isOwner: true, otherAcceptedMembers: 1 })).toBe(true);
  });

  it("requires a sole accepted owner to delete the group instead", () => {
    expect(canLeaveGroup({ isOwner: true, otherAcceptedMembers: 0 })).toBe(false);
  });
});
