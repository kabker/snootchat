export type MessageReaction = {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
};

export type ReactionGroup = {
  emoji: string;
  count: number;
  reactedByMe: boolean;
};

export function nextReaction(currentEmoji: string | undefined, selectedEmoji: string) {
  return currentEmoji === selectedEmoji ? null : selectedEmoji;
}

export function groupReactions(
  reactions: MessageReaction[],
  messageId: string,
  userId: string,
): ReactionGroup[] {
  const groups = new Map<string, ReactionGroup>();

  for (const reaction of reactions) {
    if (reaction.message_id !== messageId) continue;
    const group = groups.get(reaction.emoji) ?? {
      emoji: reaction.emoji,
      count: 0,
      reactedByMe: false,
    };
    group.count += 1;
    if (reaction.user_id === userId) group.reactedByMe = true;
    groups.set(reaction.emoji, group);
  }

  return Array.from(groups.values());
}
