import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const deleteMyGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { chatId: string }) => {
    if (!input || typeof input.chatId !== "string" || !UUID_PATTERN.test(input.chatId)) {
      throw new Error("Invalid group");
    }
    return { chatId: input.chatId };
  })
  .handler(async ({ data, context }) => {
    const { data: chat, error: chatError } = await context.supabase
      .from("chats")
      .select("id, is_group, created_by")
      .eq("id", data.chatId)
      .maybeSingle();

    if (chatError) {
      console.error("Unable to verify group ownership", chatError);
      throw new Error("Unable to verify group ownership");
    }
    if (!chat?.is_group || chat.created_by !== context.userId) {
      throw new Error("Only the group owner can delete this group");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    async function collectMedia(bucket: string): Promise<string[]> {
      const files: string[] = [];
      const folders = [data.chatId];
      while (folders.length > 0) {
        const folder = folders.pop();
        if (folder === undefined) break;
        let offset = 0;
        while (true) {
          const { data: entries, error } = await supabaseAdmin.storage.from(bucket).list(folder, {
            limit: 1000,
            offset,
            sortBy: { column: "name", order: "asc" },
          });
          if (error) throw error;
          for (const entry of entries) {
            const path = `${folder}/${entry.name}`;
            if (entry.id === null) folders.push(path);
            else files.push(path);
          }
          if (entries.length < 1000) break;
          offset += entries.length;
        }
      }
      return files;
    }

    // Gather every uploaded file before deleting the database rows. Listing is
    // paginated and recursive because images are nested under member folders.
    const media = await Promise.all([
      collectMedia("chat-images"),
      collectMedia("chat-backgrounds"),
    ]);

    const { data: deleted, error: deleteError } = await context.supabase
      .from("chats")
      .delete()
      .eq("id", data.chatId)
      .eq("created_by", context.userId)
      .eq("is_group", true)
      .select("id")
      .maybeSingle();

    if (deleteError) {
      console.error("Unable to delete group", deleteError);
      throw new Error("Unable to delete this group");
    }
    if (!deleted) throw new Error("Only the group owner can delete this group");

    let mediaCleanupFailed = false;
    for (const [index, bucket] of ["chat-images", "chat-backgrounds"].entries()) {
      const paths = media[index] ?? [];
      for (let start = 0; start < paths.length; start += 100) {
        const { error } = await supabaseAdmin.storage.from(bucket).remove(paths.slice(start, start + 100));
        if (error) {
          console.error(`Unable to remove deleted group media from ${bucket}`, error);
          mediaCleanupFailed = true;
        }
      }
    }

    return { ok: true, mediaCleanupFailed };
  });
