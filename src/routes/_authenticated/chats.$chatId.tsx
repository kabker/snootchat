import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import EmojiPicker, { EmojiStyle, Theme } from "emoji-picker-react";
import { supabase } from "@/integrations/supabase/client";
import { Avatar } from "@/components/Avatar";
import { bubbleClasses, BUBBLE_COLORS, CHAT_BACKGROUNDS, type BubbleColor, type PresetId } from "@/lib/chat-presets";
import { resolveStorageUrl, uploadFile } from "@/lib/storage";
import { ArrowLeft, Check, CheckCheck, Image as ImageIcon, Info, Palette, Send, Settings, SmilePlus, Users, X, UserRound, ChevronRight, Paperclip, Loader2, LogOut, Pencil, Trash2 } from "lucide-react";
import type { ProfileLite } from "@/lib/chats";
import { UserSearch } from "@/components/UserSearch";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MessageImage } from "@/components/MessageImage";
import { ImageCropper } from "@/components/ImageCropper";
import { useAppearance } from "@/components/AppearanceProvider";
import { useNicknames, saveNickname } from "@/lib/nicknames";
import { canCall, imageExtension } from "@/lib/call-rules";
import { groupReactions, nextReaction, type MessageReaction } from "@/lib/message-reactions";
import { canDeleteGroup, canLeaveGroup } from "@/lib/group-actions";
import { deleteMyGroup } from "@/lib/group.functions";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/chats/$chatId")({
  component: ChatThread,
  head: () => ({ meta: [
    { title: "Conversation · SnootChat" },
    { name: "description", content: "Chat with friends and personalize your SnootChat conversation." },
    { property: "og:title", content: "Conversation · SnootChat" },
    { property: "og:description", content: "Chat with friends and personalize your SnootChat conversation." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

type Chat = {
  id: string;
  is_group: boolean;
  name: string | null;
  background_type: string;
  background_value: string;
  created_by: string;
  description: string;
  icon_path: string | null;
};
type Member = {
  chat_id: string;
  user_id: string;
  status: "pending" | "accepted" | "declined";
  bubble_color: BubbleColor;
  role: "member" | "owner";
  profile: { id: string; username: string; display_name: string; avatar_url: string | null };
};
type Message = {
  id: string;
  chat_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  delivered_at: string | null;
  read_at?: string | null;
  attachment_path: string | null;
  edited_at: string | null;
  deleted_at: string | null;
};

function ChatThread() {
  const { chatId } = Route.useParams();
  const { userId } = Route.useRouteContext();
  const navigate = useNavigate();
  const deleteGroupFn = useServerFn(deleteMyGroup);
  const attachmentInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const [chat, setChat] = useState<Chat | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reactions, setReactions] = useState<MessageReaction[]>([]);
  const [pendingReactionId, setPendingReactionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Message | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [groupAction, setGroupAction] = useState<"leave" | "delete" | null>(null);
  const [groupActionBusy, setGroupActionBusy] = useState(false);
  const [showBg, setShowBg] = useState(false);
  const [showBubble, setShowBubble] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nicknames = useNicknames();
  const nameOf = (p?: { id: string; display_name: string }) => (p ? nicknames.get(p.id) || p.display_name : undefined);
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  useEffect(() => { setGroupName(chat?.name ?? ""); setGroupDesc(chat?.description ?? ""); }, [chat?.id, chat?.name, chat?.description]);
  async function saveGroupInfo(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) { toast.error("Group name is required"); return; }
    const { error } = await supabase.from("chats").update({ name: groupName.trim().slice(0, 60), description: groupDesc.trim().slice(0, 300) }).eq("id", chatId);
    if (error) { toast.error(error.message); return; }
    setChat((c) => (c ? { ...c, name: groupName.trim().slice(0, 60), description: groupDesc.trim().slice(0, 300) } : c));
    toast.success("Group updated");
  }
  async function uploadGroupIcon(file: File) {
    setIconFile(null);
    try {
      const path = `${chatId}/icon-${Date.now()}.jpg`;
      await uploadFile("chat-backgrounds", path, file);
      const { error } = await supabase.from("chats").update({ icon_path: path }).eq("id", chatId);
      if (error) throw error;
      setChat((c) => (c ? { ...c, icon_path: path } : c));
      toast.success("Group photo updated");
    } catch (err) { toast.error((err as Error).message); }
  }

  const myMembership = members.find((m) => m.user_id === userId);
  const others = members.filter((m) => m.user_id !== userId);
  const otherAccepted = others.filter((m) => m.status === "accepted");
  const isGroupOwner = canDeleteGroup(chat, userId);
  const mayLeaveGroup = canLeaveGroup({ isOwner: isGroupOwner, otherAcceptedMembers: otherAccepted.length });

  async function confirmGroupAction() {
    if (!chat?.is_group || myMembership?.status !== "accepted" || !groupAction || groupActionBusy) return;
    if (groupAction === "delete" && !isGroupOwner) return;
    if (groupAction === "leave" && !mayLeaveGroup) return;
    setGroupActionBusy(true);
    try {
      if (groupAction === "delete") {
        const result = await deleteGroupFn({ data: { chatId } });
        if (result.mediaCleanupFailed) toast.warning("Group deleted, but some uploaded files could not be removed.");
        else toast.success("Group deleted");
      } else {
        const { error } = await supabase.rpc("leave_group_chat", { target_chat_id: chatId });
        if (error) throw new Error(error.message);
        toast.success("You left the group");
      }
      setGroupAction(null);
      setShowDetails(false);
      window.dispatchEvent(new Event("snootchat:chats-changed"));
      await navigate({ to: "/chats" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update this group");
    } finally {
      setGroupActionBusy(false);
    }
  }

  async function loadAll(showSpinner = false) {
    if (showSpinner) setLoading(true);
    setLoadError(null);
    try {
      const [{ data: c, error: chatError }, { data: memberRows, error: membersError }] = await Promise.all([
      supabase.from("chats").select("*").eq("id", chatId).single(),
      supabase
        .from("chat_members")
        .select("chat_id, user_id, status, bubble_color, role")
        .eq("chat_id", chatId),
      ]);
      if (chatError) throw chatError;
      if (membersError) throw membersError;
      if (!c) throw new Error("Chat not found");

      const profileIds = Array.from(new Set((memberRows ?? []).map((row) => row.user_id)));
      const { data: profiles, error: profilesError } = profileIds.length
        ? await supabase
            .from("profiles")
            .select("id, username, display_name, avatar_url")
            .in("id", profileIds)
        : { data: [], error: null };
      if (profilesError) throw profilesError;

      const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      setMembers(
        (memberRows ?? []).map((row) => {
          const profile = profileById.get(row.user_id);
          return {
          chat_id: row.chat_id,
          user_id: row.user_id,
          status: row.status as Member["status"],
          bubble_color: row.bubble_color as BubbleColor,
          role: row.role as Member["role"],
            profile: {
              id: row.user_id,
              username: profile?.username ?? "unknown",
              display_name: profile?.display_name ?? "Snoot user",
              avatar_url: profile?.avatar_url ?? null,
            },
          };
        }),
      );
      setChat(c as Chat);

      const currentMember = (memberRows ?? []).find((row) => row.user_id === userId);
      if (currentMember?.status === "accepted") {
        const { data: msgs, error: messagesError } = await supabase
          .from("messages")
          .select("*")
          .eq("chat_id", chatId)
          .order("created_at", { ascending: true });
        if (messagesError) throw messagesError;
        const loadedMessages = (msgs ?? []) as Message[];
        setMessages(loadedMessages);
        if (loadedMessages.length > 0) {
          const { data: reactionRows, error: reactionsError } = await supabase
            .from("message_reactions")
            .select("id, message_id, user_id, emoji, created_at")
            .in("message_id", loadedMessages.map((message) => message.id));
          if (reactionsError) throw reactionsError;
          setReactions((reactionRows ?? []) as MessageReaction[]);
        } else {
          setReactions([]);
        }
      } else {
        setMessages([]);
        setReactions([]);
      }
    } catch (error) {
      setLoadError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setChat(null);
    setMembers([]);
    setMessages([]);
    setReactions([]);
    setEditingId(null);
    setDeleteTarget(null);
    setGroupAction(null);
    setShowDetails(false);
    loadAll(true);
    const ch = supabase
      .channel(`chat-${chatId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` }, (payload) => {
        if (payload.eventType === "INSERT") {
          const msg = payload.new as Message;
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          // Mark delivered if it's incoming
          if (msg.sender_id !== userId && !msg.delivered_at) {
            supabase.from("messages").update({ delivered_at: new Date().toISOString() }).eq("id", msg.id).then(() => {});
          }
        } else if (payload.eventType === "UPDATE") {
          const msg = payload.new as Message;
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, (payload) => {
        if (payload.eventType === "DELETE") {
          const oldReaction = payload.old as Partial<MessageReaction>;
          if (oldReaction.id) {
            setReactions((previous) => previous.filter((reaction) => reaction.id !== oldReaction.id));
          }
          return;
        }
        const reaction = payload.new as MessageReaction;
        setReactions((previous) => [...previous.filter((item) => item.id !== reaction.id), reaction]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_members", filter: `chat_id=eq.${chatId}` }, () => loadAll())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chats", filter: `id=eq.${chatId}` }, (payload) => setChat(payload.new as Chat))
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, userId]);

  // Typing indicator (broadcast)
  const [typingIds, setTypingIds] = useState<string[]>([]);
  const typingChannel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastTypingSent = useRef(0);
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const ch = supabase.channel(`typing:${chatId}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "typing" }, ({ payload }) => {
      const id = payload?.user_id as string | undefined;
      if (!id || id === userId) return;
      const stop = payload?.typing === false;
      clearTimeout(timers.get(id));
      if (stop) {
        setTypingIds((p) => p.filter((x) => x !== id));
        return;
      }
      setTypingIds((p) => (p.includes(id) ? p : [...p, id]));
      timers.set(id, setTimeout(() => setTypingIds((p) => p.filter((x) => x !== id)), 4000));
    }).subscribe();
    typingChannel.current = ch;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      setTypingIds([]);
      typingChannel.current = null;
      supabase.removeChannel(ch);
    };
  }, [chatId, userId]);

  function sendTyping(typing: boolean) {
    const now = Date.now();
    if (typing && now - lastTypingSent.current < 2000) return;
    lastTypingSent.current = typing ? now : 0;
    typingChannel.current?.send({ type: "broadcast", event: "typing", payload: { user_id: userId, typing } });
  }

  // Mark delivered on load, and seen while the chat is visible
  useEffect(() => {
    const undelivered = messages.filter((m) => m.sender_id !== userId && !m.delivered_at);
    if (undelivered.length > 0) {
      supabase
        .from("messages")
        .update({ delivered_at: new Date().toISOString() })
        .in("id", undelivered.map((m) => m.id))
        .then(() => {});
    }
    const markSeen = () => {
      if (document.visibilityState !== "visible") return;
      const unseen = messages.filter((m) => m.sender_id !== userId && !m.read_at);
      if (unseen.length === 0) return;
      const now = new Date().toISOString();
      supabase
        .from("messages")
        .update({ read_at: now, delivered_at: now })
        .in("id", unseen.map((m) => m.id))
        .is("read_at", null)
        .then(() => {});
    };
    markSeen();
    document.addEventListener("visibilitychange", markSeen);
    return () => document.removeEventListener("visibilitychange", markSeen);
  }, [messages, userId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  // Download custom backgrounds through the current member's storage access.
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    if (!chat || chat.background_type !== "custom") {
      setCustomBgUrl(null);
      return;
    }
    resolveStorageUrl(chat.background_value, "chat-backgrounds").then((url) => {
      objectUrl = url?.startsWith("blob:") ? url : null;
      if (cancelled) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        return;
      }
      setCustomBgUrl(url);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [chat?.background_type, chat?.background_value]);

  async function sendMessage() {
    const text = input.trim();
    if (!text || !myMembership || myMembership.status !== "accepted") return;
    sendTyping(false);
    setInput("");
    const { error } = await supabase.from("messages").insert({
      chat_id: chatId,
      sender_id: userId,
      body: text,
    });
    if (error) {
      toast.error(error.message);
      setInput(text);
    }
  }

  function startEditing(message: Message) {
    if (message.deleted_at) return;
    setEditingId(message.id);
    setEditDraft(message.body);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditDraft("");
  }

  async function saveEdit(message: Message) {
    const body = editDraft.trim();
    if (!body) {
      toast.error("Message cannot be empty");
      return;
    }
    if (body === message.body) {
      cancelEditing();
      return;
    }
    setSavingEdit(true);
    try {
      const { data, error } = await supabase
        .from("messages")
        .update({ body })
        .eq("id", message.id)
        .eq("sender_id", userId)
        .is("deleted_at", null)
        .select()
        .single();
      if (error) throw error;
      setMessages((previous) => previous.map((item) => item.id === message.id ? data as Message : item));
      cancelEditing();
      toast.success("Message edited");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteMessage() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase
        .from("messages")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", deleteTarget.id)
        .eq("sender_id", userId)
        .is("deleted_at", null)
        .select()
        .single();
      if (error) throw error;
      setMessages((previous) => previous.map((item) => item.id === deleteTarget.id ? data as Message : item));
      if (editingId === deleteTarget.id) cancelEditing();
      setDeleteTarget(null);
      toast.success("Message deleted");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  async function reactToMessage(message: Message, emoji: string) {
    if (pendingReactionId || message.deleted_at || myMembership?.status !== "accepted") return;
    const existing = reactions.find((reaction) => reaction.message_id === message.id && reaction.user_id === userId);
    const selected = nextReaction(existing?.emoji, emoji);
    setPendingReactionId(message.id);

    try {
      if (existing && selected === null) {
        setReactions((previous) => previous.filter((reaction) => reaction.id !== existing.id));
        const { error } = await supabase
          .from("message_reactions")
          .delete()
          .eq("id", existing.id)
          .eq("user_id", userId);
        if (error) {
          setReactions((previous) => previous.some((reaction) => reaction.id === existing.id) ? previous : [...previous, existing]);
          throw error;
        }
        return;
      }

      if (!selected) return;
      const optimistic: MessageReaction = existing
        ? { ...existing, emoji: selected }
        : {
            id: `pending-${message.id}-${userId}`,
            message_id: message.id,
            user_id: userId,
            emoji: selected,
            created_at: new Date().toISOString(),
          };
      setReactions((previous) => [
        ...previous.filter((reaction) => !(reaction.message_id === message.id && reaction.user_id === userId)),
        optimistic,
      ]);
      const { data, error } = await supabase
        .from("message_reactions")
        .upsert(
          { message_id: message.id, user_id: userId, emoji: selected },
          { onConflict: "message_id,user_id" },
        )
        .select("id, message_id, user_id, emoji, created_at")
        .single();
      if (error) {
        setReactions((previous) => [
          ...previous.filter((reaction) => !(reaction.message_id === message.id && reaction.user_id === userId)),
          ...(existing ? [existing] : []),
        ]);
        throw error;
      }
      const saved = data as MessageReaction;
      setReactions((previous) => [
        ...previous.filter((reaction) => !(reaction.message_id === message.id && reaction.user_id === userId)),
        saved,
      ]);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setPendingReactionId(null);
    }
  }

  async function sendAttachment(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading || !canCall(myMembership?.status)) return;
    const extension = imageExtension(file.type);
    if (!extension) { toast.error("Choose a PNG, JPEG, GIF, or WebP image."); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error("Choose an image smaller than 10 MB."); return; }
    const path = `${chatId}/${userId}/${crypto.randomUUID()}.${extension}`;
    setUploading(true);
    try {
      const { error: uploadError } = await supabase.storage.from("chat-images").upload(path, file, { contentType: file.type });
      if (uploadError) throw uploadError;
      const { data, error } = await supabase.from("messages").insert({ chat_id: chatId, sender_id: userId, body: "", attachment_path: path }).select().single();
      if (error) { await supabase.storage.from("chat-images").remove([path]); throw error; }
      if (data) setMessages(prev => prev.some(m => m.id === data.id) ? prev : [...prev, data as Message]);
    } catch (error) { toast.error((error as Error).message); }
    finally { setUploading(false); }
  }

  async function setBubbleColor(color: BubbleColor) {
    const { error } = await supabase
      .from("chat_members")
      .update({ bubble_color: color })
      .eq("chat_id", chatId)
      .eq("user_id", userId);
    if (error) toast.error(error.message);
    else setShowBubble(false);
  }

  async function setPresetBackground(preset: PresetId) {
    const { error } = await supabase
      .from("chats")
      .update({ background_type: "preset", background_value: preset })
      .eq("id", chatId);
    if (error) toast.error(error.message);
    else setShowBg(false);
  }

  const [bgFile, setBgFile] = useState<File | null>(null);
  function pickBackground(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) setBgFile(f);
  }
  async function uploadBackground(file: File) {
    setBgFile(null);
    const path = `${chatId}/${Date.now()}-${file.name}`;
    try {
      await uploadFile("chat-backgrounds", path, file);
      const { error } = await supabase
        .from("chats")
        .update({ background_type: "custom", background_value: path })
        .eq("id", chatId);
      if (error) throw error;
      setShowBg(false);
      toast.success("Background updated");
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function addMember(p: ProfileLite): Promise<void> {
    if (members.find((m) => m.user_id === p.id)) { toast.error("Already a member"); return; }
    const { error } = await supabase.from("chat_members").insert({
      chat_id: chatId,
      user_id: p.id,
      status: "pending",
      invited_by: userId,
    });
    if (error) { toast.error(error.message); return; }
    toast.success("Invite sent");
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading…</div>;
  }

  if (loadError || !chat || !myMembership) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-muted-foreground">Unable to open this chat.</p>
        {loadError && <p className="max-w-md text-sm text-muted-foreground">{loadError}</p>}
        <div className="flex gap-2">
          <Button onClick={() => navigate({ to: "/chats" })} className="rounded-full bg-secondary px-4 py-2 text-sm font-medium">
            Back to chats
          </Button>
          <Button onClick={() => loadAll(true)} className="rounded-full bg-primary text-primary-foreground px-4 py-2 text-sm font-medium">
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const bgPresetClass =
    chat.background_type === "preset"
      ? CHAT_BACKGROUNDS.find((b) => b.id === chat.background_value)?.className ?? "bg-preset-midnight"
      : "";

  const title = chat.is_group
    ? chat.name ?? "Group chat"
    : nameOf(others[0]?.profile) ?? "Chat";

  return (
    <div className="h-full flex relative">
    <div className="min-w-0 flex-1 flex flex-col h-full">
      <header className="flex flex-wrap items-center gap-2 px-3 py-3 border-b border-border bg-background shrink-0 z-10">
        <Button variant="ghost" size="icon" aria-label="Back to chats" onClick={() => navigate({ to: "/chats" })} className="rounded-full md:hidden">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        {chat.is_group && chat.icon_path ? (
          <Avatar displayName={title} avatarPath={chat.icon_path} bucket="chat-backgrounds" size={40} />
        ) : chat.is_group ? (
          <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center"><Users className="w-5 h-5" /></div>
        ) : others[0] ? (
          <Link to="/u/$username" params={{ username: others[0].profile.username }}>
            <Avatar displayName={title} avatarPath={others[0].profile.avatar_url} size={40} />
          </Link>
        ) : (
          <Avatar displayName={title} size={40} />
        )}
        <div className="flex-1 min-w-16">
          <p className="font-semibold truncate">{title}</p>
          <p className="text-xs text-muted-foreground truncate">
            {chat.is_group
              ? `${otherAccepted.length + 1} members${others.some((o) => o.status === "pending") ? " · some pending" : ""}`
              : others[0]?.status === "pending"
                ? "Waiting for them to accept…"
                : `@${others[0]?.profile.username ?? ""}`}
          </p>
        </div>
        <Button variant="ghost" size="icon" title="Chat customization" onClick={() => setShowBubble(true)} className="hidden sm:inline-flex p-2 rounded-full hover:bg-secondary" aria-label="Bubble color">
          <Palette className="w-5 h-5" />
        </Button>
        <Button variant="ghost" size="icon" title="Chat customization" onClick={() => setShowBg(true)} className="hidden sm:inline-flex p-2 rounded-full hover:bg-secondary" aria-label="Background">
          <ImageIcon className="w-5 h-5" />
        </Button>
        {chat.is_group && (
          <Button variant="ghost" size="icon" title="Chat customization" onClick={() => setShowMembers(true)} className="p-2 rounded-full hover:bg-secondary" aria-label="Members">
            <Settings className="w-5 h-5" />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="rounded-full text-primary" aria-label="Chat details" title="Chat details" onClick={() => setShowDetails(!showDetails)}><Info /></Button>
      </header>

      <div
        ref={scrollRef}
        className={`flex-1 min-h-0 overflow-y-auto px-4 py-6 ${bgPresetClass}`}
        style={
          chat.background_type === "custom" && customBgUrl
            ? { backgroundImage: `url(${customBgUrl})`, backgroundSize: "cover", backgroundPosition: "center" }
            : undefined
        }
      >
        <div className="max-w-2xl mx-auto flex flex-col gap-2">
          {myMembership.status !== "accepted" && (
            <div className="bg-card/90 backdrop-blur rounded-2xl p-4 text-center text-sm">
              You need to accept the invite to see messages.
            </div>
          )}
          {messages.map((m) => {
            const mine = m.sender_id === userId;
            const sender = members.find((x) => x.user_id === m.sender_id);
            const color: BubbleColor = mine ? myMembership.bubble_color : "blue"; // gray for others
            const editing = editingId === m.id;
            const reactionGroups = groupReactions(reactions, m.id, userId);
            return (
              <div key={m.id} data-message-id={m.id} className={`group flex items-center gap-1 ${mine ? "justify-end" : "justify-start"}`}>
                {mine && !m.deleted_at && !editing && (
                  <div className="flex shrink-0 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    <ReactionPicker
                      align="end"
                      disabled={pendingReactionId === m.id}
                      onSelect={(emoji) => void reactToMessage(m, emoji)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-full bg-background/80 text-muted-foreground hover:text-foreground"
                      aria-label="Edit message"
                      title="Edit message"
                      onClick={() => startEditing(m)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-full bg-background/80 text-muted-foreground hover:text-destructive"
                      aria-label="Delete message"
                      title="Delete message"
                      onClick={() => setDeleteTarget(m)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )}
                <div className="max-w-[75%] flex flex-col gap-0.5">
                  {chat.is_group && !mine && sender && (
                    <span className="text-[11px] text-foreground bg-background/80 rounded-full px-2 self-start">{nameOf(sender.profile)}</span>
                  )}
                  {m.deleted_at ? (
                    <div className="rounded-2xl border border-border bg-card/80 px-4 py-2 text-sm italic text-muted-foreground">
                      Message deleted
                    </div>
                  ) : (
                    <>
                      {m.attachment_path && <MessageImage path={m.attachment_path} />}
                      {editing ? (
                        <div className="min-w-56 rounded-2xl bg-card p-2 shadow-sm ring-1 ring-border">
                          <textarea
                            autoFocus
                            aria-label="Edit message text"
                            value={editDraft}
                            maxLength={4000}
                            rows={3}
                            onChange={(event) => setEditDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") cancelEditing();
                              if (event.key === "Enter" && !event.shiftKey) {
                                event.preventDefault();
                                void saveEdit(m);
                              }
                            }}
                            className="w-full resize-none rounded-xl bg-input px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                          />
                          <div className="mt-2 flex justify-end gap-2">
                            <Button type="button" variant="ghost" size="sm" onClick={cancelEditing} disabled={savingEdit}>Cancel</Button>
                            <Button type="button" size="sm" onClick={() => void saveEdit(m)} disabled={savingEdit || !editDraft.trim()}>
                              {savingEdit ? <Loader2 className="size-4 animate-spin" /> : "Save"}
                            </Button>
                          </div>
                        </div>
                      ) : m.body ? (
                        <div
                          className={`px-4 py-2 rounded-2xl whitespace-pre-wrap [overflow-wrap:anywhere] ${
                            mine
                              ? bubbleClasses(color)
                              : "bg-bubble-gray text-bubble-gray-foreground"
                          }`}
                        >
                          {m.body}
                        </div>
                      ) : null}
                      {m.edited_at && !editing && (
                        <span className={`text-[10px] text-muted-foreground bg-background/80 rounded-full px-1.5 ${mine ? "self-end" : "self-start"}`}>
                          Edited
                        </span>
                      )}
                    </>
                  )}
                  {!m.deleted_at && reactionGroups.length > 0 && (
                    <div className={`flex flex-wrap gap-1 py-0.5 ${mine ? "justify-end" : "justify-start"}`} aria-label="Message reactions">
                      {reactionGroups.map((group) => (
                        <Button
                          key={group.emoji}
                          type="button"
                          variant="ghost"
                          disabled={pendingReactionId === m.id}
                          aria-pressed={group.reactedByMe}
                          aria-label={`${group.reactedByMe ? "Remove your" : "React with"} ${group.emoji} reaction, ${group.count} total`}
                          title={group.reactedByMe ? "Remove your reaction" : `React with ${group.emoji}`}
                          onClick={() => void reactToMessage(m, group.emoji)}
                          className={`h-7 gap-1 rounded-full border px-2 text-sm shadow-sm ${
                            group.reactedByMe
                              ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
                              : "border-border bg-background/90 text-foreground hover:bg-secondary"
                          }`}
                        >
                          <span aria-hidden="true">{group.emoji}</span>
                          <span className="text-xs font-medium">{group.count}</span>
                        </Button>
                      ))}
                    </div>
                  )}
                  {mine && !editing && (
                    <span className="self-end text-[10px] text-muted-foreground bg-background/80 rounded-full px-1.5 flex items-center gap-0.5">
                      {m.delivered_at ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                      {m.read_at ? "Seen" : m.delivered_at ? "Delivered" : "Sent"}
                      {m.read_at && <span role="img" aria-label="Seen">👀</span>}
                    </span>
                  )}
                </div>
                {!mine && !m.deleted_at && (
                  <div className="flex shrink-0 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    <ReactionPicker
                      align="start"
                      disabled={pendingReactionId === m.id}
                      onSelect={(emoji) => void reactToMessage(m, emoji)}
                    />
                  </div>
                )}
              </div>
            );
          })}
          {typingIds.length > 0 && (
            <div className="flex justify-start">
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] text-foreground bg-background/80 rounded-full px-2 self-start">
                  {typingIds
                    .map((id) => members.find((x) => x.user_id === id)?.profile.display_name ?? "Someone")
                    .join(", ")}{" "}
                  {typingIds.length > 1 ? "are" : "is"} typing
                </span>
                <div className="px-4 py-3 rounded-2xl bg-bubble-gray text-bubble-gray-foreground flex gap-1" aria-label="Typing">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="size-2 rounded-full bg-current opacity-60 animate-bounce" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-border p-3 bg-background">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="max-w-2xl mx-auto flex gap-2 items-end"
        >
          <input ref={attachmentInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={sendAttachment} aria-label="Choose image or GIF" />
          <Button type="button" variant="ghost" size="icon" className="rounded-full text-primary size-11 shrink-0" aria-label="Attach image or GIF" title="Attach image or GIF" disabled={uploading || myMembership.status !== "accepted"} onClick={() => attachmentInput.current?.click()}>{uploading ? <Loader2 className="size-5 animate-spin" /> : <Paperclip className="size-5" />}</Button>
          <textarea
            aria-label="Message"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              sendTyping(e.target.value.trim().length > 0);
            }}
            onBlur={() => sendTyping(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder={myMembership.status === "accepted" ? "Message…" : "Accept the invite to send messages"}
            disabled={myMembership.status !== "accepted"}
            rows={1}
            className="flex-1 min-w-0 resize-none rounded-full bg-input px-4 py-2.5 outline-none focus:ring-2 focus:ring-ring max-h-32 disabled:opacity-60"
          />
          <Button
            type="submit"
            disabled={!input.trim() || myMembership.status !== "accepted"}
            variant="ghost" size="icon" className="rounded-full text-primary size-11 disabled:opacity-40"
            aria-label="Send"
          >
            <Send className="w-5 h-5" />
          </Button>
        </form>
      </div>

    </div>
    {showDetails && <aside aria-label="Chat details panel" className="absolute inset-0 z-20 bg-background lg:static lg:w-64 xl:w-72 shrink-0 border-l border-border overflow-y-auto p-5">
      <div className="flex justify-end"><Button variant="ghost" size="icon" aria-label="Close chat details" onClick={() => setShowDetails(false)}><X /></Button></div>
      <div className="flex flex-col items-center text-center pt-4 pb-8">
        {chat.is_group && chat.icon_path ? <Avatar displayName={title} avatarPath={chat.icon_path} bucket="chat-backgrounds" size={80} /> : chat.is_group ? <div className="size-20 rounded-full bg-secondary flex items-center justify-center"><Users className="size-9" /></div> : <Avatar displayName={title} avatarPath={others[0]?.profile.avatar_url} size={80} />}
        <h2 className="font-bold mt-4 break-words w-full">{title}</h2>
        {!chat.is_group && <p className="text-sm text-muted-foreground break-all">@{others[0]?.profile.username}</p>}
        {chat.is_group && chat.description && <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap break-words w-full">{chat.description}</p>}
        {!chat.is_group && others[0] && <Button asChild variant="secondary" size="icon" className="rounded-full mt-4"><Link to="/u/$username" params={{ username: others[0].profile.username }} title="View profile" aria-label="View profile"><UserRound /></Link></Button>}
      </div>
      {chat.is_group && myMembership.status === "accepted" && <form onSubmit={saveGroupInfo} className="mb-6 space-y-2">
        <h3 className="text-sm font-semibold">Group info</h3>
        <label className="flex cursor-pointer items-center justify-center rounded-lg bg-secondary px-3 py-2 text-sm font-medium text-primary">
          Change group photo
          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setIconFile(f); }} />
        </label>
        <input value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={60} placeholder="Group name" aria-label="Group name" className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
        <textarea value={groupDesc} onChange={(e) => setGroupDesc(e.target.value)} maxLength={300} rows={3} placeholder="Description" aria-label="Group description" className="w-full resize-none rounded-lg bg-input px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
        <Button type="submit" size="sm" className="w-full">Save</Button>
      </form>}
      {!chat.is_group && others[0] && <div className="mb-6"><h3 className="text-sm font-semibold mb-2">Nickname</h3><NicknameField ownerId={userId} target={others[0].profile} current={nicknames.get(others[0].user_id) ?? ""} /></div>}
      <h3 className="text-sm font-semibold mb-3">Customize chat</h3>
      <Button variant="ghost" onClick={() => setShowBubble(true)} className="w-full justify-start h-12"><Palette /> Bubble color <ChevronRight className="ml-auto" /></Button>
      <Button variant="ghost" onClick={() => setShowBg(true)} className="w-full justify-start h-12"><ImageIcon /> Background <ChevronRight className="ml-auto" /></Button>
      {chat.is_group && <Button variant="ghost" onClick={() => setShowMembers(true)} className="w-full justify-start h-12"><Users /> Members <ChevronRight className="ml-auto" /></Button>}
      {chat.is_group && myMembership.status === "accepted" && <div className="mt-6 border-t border-border pt-3 space-y-1">
        <Button variant="ghost" className="w-full justify-start h-12 text-destructive hover:text-destructive" disabled={!mayLeaveGroup || groupActionBusy} onClick={() => setGroupAction("leave")}><LogOut /> Leave group</Button>
        {isGroupOwner && <Button variant="ghost" className="w-full justify-start h-12 text-destructive hover:text-destructive" disabled={groupActionBusy} onClick={() => setGroupAction("delete")}><Trash2 /> Delete group</Button>}
        {isGroupOwner && !mayLeaveGroup && <p className="text-xs text-muted-foreground px-4">You’re the only accepted member. Delete the group instead.</p>}
      </div>}
    </aside>}

      <AlertDialog open={groupAction !== null} onOpenChange={(open) => { if (!open && !groupActionBusy) setGroupAction(null); }}>
        <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md rounded-lg" onEscapeKeyDown={(event) => { if (groupActionBusy) event.preventDefault(); }}>
          <AlertDialogHeader>
            <AlertDialogTitle>{groupAction === "delete" ? "Delete group?" : "Leave group?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {groupAction === "delete" ? "This permanently deletes the group, messages, reactions, and uploaded images for everyone. This can’t be undone." : isGroupOwner ? "You’ll lose access to this group. Ownership will pass to the longest-standing accepted member, and the group will stay available to everyone else." : "You’ll lose access to this group and its messages. The group will stay available to everyone else."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <Button variant="secondary" disabled={groupActionBusy} onClick={() => setGroupAction(null)}>Cancel</Button>
            <Button variant="destructive" disabled={groupActionBusy} onClick={() => void confirmGroupAction()}>
              {groupActionBusy ? <Loader2 className="size-4 animate-spin" /> : groupAction === "delete" ? <Trash2 className="size-4" /> : <LogOut className="size-4" />}
              {groupAction === "delete" ? "Delete group" : "Leave group"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {deleteTarget && (
        <Sheet onClose={() => { if (!deleting) setDeleteTarget(null); }} title="Delete message?">
          <p className="mt-3 text-sm text-muted-foreground">Everyone in the chat will see “Message deleted.” This can’t be undone.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={() => void deleteMessage()} disabled={deleting}>
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              Delete
            </Button>
          </div>
        </Sheet>
      )}
      {bgFile && <ImageCropper file={bgFile} aspect={9 / 16} shape="rect" title="Crop background" onCancel={() => setBgFile(null)} onDone={(f) => void uploadBackground(f)} />}
      {iconFile && <ImageCropper file={iconFile} onCancel={() => setIconFile(null)} onDone={(f) => void uploadGroupIcon(f)} />}
      {showBubble && (
        <Sheet onClose={() => setShowBubble(false)} title="Your bubble color">
          <div className="grid grid-cols-4 gap-3 mt-4">
            {BUBBLE_COLORS.map((c) => (
              <Button variant="ghost"
                key={c}
                onClick={() => setBubbleColor(c)}
                className={`h-auto aspect-square rounded-lg ${bubbleClasses(c)} flex items-end p-2 text-xs font-medium capitalize ${myMembership.bubble_color === c ? "ring-2 ring-primary" : ""}`}
              >
                {c}
              </Button>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Only your sent messages use this color. Each person picks their own.</p>
        </Sheet>
      )}

      {showBg && (
        <Sheet onClose={() => setShowBg(false)} title="Chat background">
          <div className="grid grid-cols-4 gap-3 mt-4">
            {CHAT_BACKGROUNDS.map((b) => (
              <Button variant="ghost"
                key={b.id}
                onClick={() => setPresetBackground(b.id)}
                className={`h-auto aspect-square rounded-lg ${b.className} flex items-end p-2 text-xs font-medium text-foreground [&>span]:bg-background/80 ${chat.background_type === "preset" && chat.background_value === b.id ? "ring-2 ring-primary" : ""}`}
              >
                <span className="rounded-full px-2 py-0.5">{b.name}</span>
              </Button>
            ))}
          </div>
          <label className="mt-4 block cursor-pointer rounded-2xl border border-dashed border-border p-4 text-center hover:bg-secondary">
            <ImageIcon className="w-5 h-5 mx-auto mb-1" />
            <span className="text-sm">Upload custom background</span>
            <input type="file" accept="image/*" className="hidden" onChange={pickBackground} />
          </label>
          <p className="mt-2 text-xs text-muted-foreground text-center">Everyone in the chat sees the same background.</p>
        </Sheet>
      )}

      {showMembers && (
        <Sheet onClose={() => setShowMembers(false)} title="Members">
          <ul className="mt-4 space-y-2">
            {members.map((m) => (
              <Fragment key={m.user_id}><li className="flex items-center gap-3 p-2">
                <Link
                  to="/u/$username"
                  params={{ username: m.profile.username }}
                  className="flex items-center gap-3 flex-1 min-w-0"
                >
                  <Avatar displayName={nameOf(m.profile) ?? ""} avatarPath={m.profile.avatar_url} size={36} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{nameOf(m.profile)}</p>
                    <p className="text-xs text-muted-foreground truncate">@{m.profile.username} · {m.status}</p>
                  </div>
                </Link>
                {m.role === "owner" && <span className="text-[10px] uppercase text-primary">Owner</span>}
              </li>
              {m.user_id !== userId && <li key={`n-${m.user_id}`} className="pl-12 pb-2"><NicknameField ownerId={userId} target={m.profile} current={nicknames.get(m.user_id) ?? ""} /></li>}</Fragment>
            ))}
          </ul>
          <div className="mt-4">
            <UserSearch
              placeholder="Add someone by username"
              excludeIds={members.map((m) => m.user_id)}
              onSelect={(p) => addMember(p)}
            />
          </div>
        </Sheet>
      )}
    </div>
  );
}

function ReactionPicker({
  align,
  disabled,
  onSelect,
}: {
  align: "start" | "end";
  disabled: boolean;
  onSelect: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { appearance } = useAppearance();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          className="size-8 rounded-full bg-background/80 text-muted-foreground hover:text-primary"
          aria-label="Add reaction to message"
          title="Add reaction"
        >
          {disabled ? <Loader2 className="size-4 animate-spin" /> : <SmilePlus className="size-4" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align={align}
        sideOffset={8}
        className="w-auto overflow-hidden rounded-2xl border-border bg-popover p-0 shadow-xl"
      >
        <EmojiPicker
          width="min(350px, calc(100vw - 2rem))"
          height={400}
          theme={appearance === "dark" ? Theme.DARK : Theme.LIGHT}
          emojiStyle={EmojiStyle.NATIVE}
          lazyLoadEmojis
          autoFocusSearch={false}
          searchPlaceholder="Search emoji"
          previewConfig={{ showPreview: false }}
          onEmojiClick={(emojiData) => {
            onSelect(emojiData.emoji);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function Sheet({ children, onClose, title }: { children: React.ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 bg-foreground/40 z-50 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-md bg-card rounded-3xl border border-border p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">{title}</h3>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X className="w-5 h-5" /></Button>
        </div>
        {children}
      </div>
    </div>
  );
}


function NicknameField({ ownerId, target, current }: { ownerId: string; target: { id: string; display_name: string }; current: string }) {
  const [value, setValue] = useState(current);
  useEffect(() => setValue(current), [current]);
  if (ownerId === target.id) return null;
  return (
    <form className="flex gap-2" onSubmit={async (e) => {
      e.preventDefault();
      try { await saveNickname(ownerId, target.id, value); toast.success(value.trim() ? "Nickname saved" : "Nickname removed"); }
      catch (err) { toast.error((err as Error).message); }
    }}>
      <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} placeholder={`Nickname for ${target.display_name}`} aria-label={`Nickname for ${target.display_name}`}
        className="min-w-0 flex-1 rounded-lg bg-input px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring" />
      <Button type="submit" size="sm" variant="secondary">Save</Button>
    </form>
  );
}
