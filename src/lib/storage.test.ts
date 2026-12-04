import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSignedUrl: vi.fn(),
  from: vi.fn(),
  getSession: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: mocks.getSession },
    storage: { from: mocks.from },
  },
}));

import { resolveStorageUrl } from "./storage";

describe("private chat media downloads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ createSignedUrl: mocks.createSignedUrl });
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: "member-token" } } });
    mocks.fetch.mockResolvedValue(new Response(new Blob(["image"], { type: "image/png" }), { status: 200 }));
    vi.stubGlobal("fetch", mocks.fetch);
    vi.stubGlobal("crypto", { randomUUID: () => "fresh-membership-check" });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://snootchat.test/member-only-image");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("checks membership with a fresh request instead of a cached response or signed link", async () => {
    await expect(resolveStorageUrl("chat-id/user-id/photo.png", "chat-images")).resolves.toBe("blob:https://snootchat.test/member-only-image");
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url).toContain("/storage/v1/object/chat-images/chat-id/user-id/photo.png?membership_check=fresh-membership-check");
    expect(options).toMatchObject({
      cache: "no-store",
      headers: { Authorization: "Bearer member-token" },
    });
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });
});
