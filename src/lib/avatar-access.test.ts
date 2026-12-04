import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const policy = readFileSync(new URL("../../drizzle/migrations/0012_restrict_avatar_reads_to_authorized_profiles.sql", import.meta.url), "utf8");

describe("private avatar read policy", () => {
  it("requires a signed-in caller and restricts owner reads to their folder", () => {
    expect(policy).toContain("TO authenticated");
    expect(policy).toContain("AND (SELECT auth.uid()) IS NOT NULL");
    expect(policy).toContain("(storage.foldername(name))[1] = (SELECT auth.uid())::text");
  });

  it("limits shared reads to the current photo of an authorized profile", () => {
    expect(policy).toContain("p.avatar_url = storage.objects.name");
    expect(policy).toContain("AND p.id::text = (storage.foldername(storage.objects.name))[1]");
    expect(policy).toContain("AND (p.id = (SELECT auth.uid()) OR private.shares_chat_with(p.id, (SELECT auth.uid())))");
  });
});