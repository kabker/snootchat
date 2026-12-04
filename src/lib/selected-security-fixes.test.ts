import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../drizzle/migrations/0014_restrict_profile_discovery_and_chat_invites.sql", import.meta.url),
  "utf8",
);

describe("selected access protections", () => {
  it("keeps display names and avatars private during username searches", () => {
    const search = migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION public.search_profiles"), migration.indexOf("REVOKE ALL ON FUNCTION public.search_profiles"));
    expect(search).toContain("private.shares_chat_with(p.id, auth.uid()) THEN p.display_name");
    expect(search).toContain("ELSE p.username");
    expect(search).toContain("private.shares_chat_with(p.id, auth.uid()) THEN p.avatar_url");
    expect(search).toContain("ELSE NULL");
  });

  it("keeps display names and avatars private during exact username lookups", () => {
    const lookup = migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION public.find_profile_by_username"), migration.indexOf("REVOKE ALL ON FUNCTION public.find_profile_by_username"));
    expect(lookup).toContain("private.shares_chat_with(p.id, auth.uid()) THEN p.display_name");
    expect(lookup).toContain("ELSE p.username");
    expect(lookup).toContain("private.shares_chat_with(p.id, auth.uid()) THEN p.avatar_url");
    expect(lookup).toContain("ELSE NULL");
  });

  it("prevents chat members from transferring ownership", () => {
    expect(migration).toContain("IF NEW.created_by IS DISTINCT FROM OLD.created_by");
    expect(migration).toContain("RAISE EXCEPTION 'Chat ownership cannot be transferred by a member'");
    expect(migration).toContain("BEFORE UPDATE ON public.chats");
  });

  it("allows only pending, ordinary memberships invited by an accepted member", () => {
    const invitePolicy = migration.slice(migration.indexOf('CREATE POLICY "Add members to chat"'));
    expect(invitePolicy).toContain("private.is_chat_accepted(chat_id, auth.uid())");
    expect(invitePolicy).toContain("status = 'pending'");
    expect(invitePolicy).toContain("role = 'member'");
    expect(invitePolicy).toContain("invited_by = auth.uid()");
  });
});
