import { supabase } from "@/integrations/supabase/client";

const AUTHENTICATED_DOWNLOAD_BUCKETS = new Set(["avatars", "chat-images", "chat-backgrounds"]);

// Private media is downloaded through its current storage policy on every load.
// Blob URLs stay inside this browser session, unlike reusable signed links.
export async function resolveStorageUrl(value: string | null | undefined, bucket: string): Promise<string | null> {
  if (!value) return null;
  if (AUTHENTICATED_DOWNLOAD_BUCKETS.has(bucket)) {
    if (value.startsWith("http://") || value.startsWith("https://")) return null;
    const { data: { session } } = await supabase.auth.getSession();
    const baseUrl = import.meta.env.VITE_SUPABASE_URL;
    const apiKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!session || !baseUrl || !apiKey) return null;
    const encodedPath = value.split("/").map(encodeURIComponent).join("/");
    // A unique URL and no-store prevent a previously authorized cached response
    // from remaining available after the member leaves the chat.
    const response = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${encodedPath}?membership_check=${crypto.randomUUID()}`, {
      cache: "no-store",
      headers: { apikey: apiKey, Authorization: `Bearer ${session.access_token}` },
    });
    if (!response.ok) return null;
    return URL.createObjectURL(await response.blob());
  }
  if (value.startsWith("http://") || value.startsWith("https://")) return value;
  const { data } = await supabase.storage.from(bucket).createSignedUrl(value, 60 * 60);
  return data?.signedUrl ?? null;
}

export async function uploadFile(bucket: string, path: string, file: File): Promise<string> {
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw error;
  return path;
}
