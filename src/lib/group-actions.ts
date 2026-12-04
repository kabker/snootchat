export type GroupOwnership = {
  is_group: boolean;
  created_by: string;
};

export function canDeleteGroup(chat: GroupOwnership | null, userId: string): boolean {
  return chat?.is_group === true && chat.created_by === userId;
}

export function canLeaveGroup({
  isOwner,
  otherAcceptedMembers,
}: {
  isOwner: boolean;
  otherAcceptedMembers: number;
}): boolean {
  return !isOwner || otherAcceptedMembers > 0;
}
