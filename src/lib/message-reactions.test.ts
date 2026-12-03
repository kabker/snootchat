import { describe, expect, it } from "vitest";
import { groupReactions, nextReaction, type MessageReaction } from "./message-reactions";

const reaction = (id: string, userId: string, emoji: string): MessageReaction => ({
  id,
  message_id: "message-1",
  user_id: userId,
  emoji,
  created_at: "2026-12-03T14:00:00Z",
});

describe("message reactions", () => {
  it("selecting the current emoji removes it", () => {
    expect(nextReaction("❤️", "❤️")).toBeNull();
  });

  it("selecting a different emoji replaces the participant's reaction", () => {
    expect(nextReaction("❤️", "😂")).toBe("😂");
    expect(nextReaction(undefined, "🫶🏽")).toBe("🫶🏽");
  });

  it("groups identical emoji and marks the current participant's reaction", () => {
    expect(groupReactions([
      reaction("1", "user-1", "❤️"),
      reaction("2", "user-2", "❤️"),
      reaction("3", "user-2", "🎉"),
    ], "message-1", "user-1")).toEqual([
      { emoji: "❤️", count: 2, reactedByMe: true },
      { emoji: "🎉", count: 1, reactedByMe: false },
    ]);
  });

  it("does not show reactions from another message", () => {
    expect(groupReactions([{ ...reaction("1", "user-1", "👍"), message_id: "message-2" }], "message-1", "user-1")).toEqual([]);
  });
});
