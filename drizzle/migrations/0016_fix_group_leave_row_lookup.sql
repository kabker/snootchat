CREATE OR REPLACE FUNCTION public.leave_group_chat(target_chat_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  group_chat public.chats%ROWTYPE;
  membership_status text;
  heir_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to leave a group'; END IF;
  SELECT c.* INTO group_chat FROM public.chats c WHERE c.id = target_chat_id FOR UPDATE;
  IF NOT FOUND OR NOT group_chat.is_group THEN RAISE EXCEPTION 'Group not found'; END IF;
  SELECT m.status INTO membership_status FROM public.chat_members m WHERE m.chat_id = target_chat_id AND m.user_id = auth.uid();
  IF membership_status IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Only accepted members can leave a group'; END IF;
  IF group_chat.created_by = auth.uid() THEN
    SELECT m.user_id INTO heir_id FROM public.chat_members m
    WHERE m.chat_id = target_chat_id AND m.status = 'accepted' AND m.user_id <> auth.uid()
    ORDER BY m.created_at, m.user_id LIMIT 1;
    IF heir_id IS NULL THEN RAISE EXCEPTION 'You are the only accepted member. Delete the group instead.'; END IF;
    PERFORM set_config('snootchat.group_owner_transfer', 'on', true);
    UPDATE public.chats SET created_by = heir_id, updated_at = now() WHERE id = target_chat_id;
    UPDATE public.chat_members SET role = 'owner' WHERE chat_id = target_chat_id AND user_id = heir_id;
  END IF;
  DELETE FROM public.chat_members WHERE chat_id = target_chat_id AND user_id = auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.leave_group_chat(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_group_chat(uuid) TO authenticated, service_role;