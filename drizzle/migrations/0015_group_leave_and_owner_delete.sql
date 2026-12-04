CREATE POLICY "Owners delete groups"
ON public.chats FOR DELETE TO authenticated
USING (
  is_group
  AND created_by = (select auth.uid())
  AND private.is_chat_accepted(id, (select auth.uid()))
);

DROP POLICY "Leave own membership" ON public.chat_members;
CREATE POLICY "Leave own membership"
ON public.chat_members FOR DELETE TO authenticated
USING (
  user_id = (select auth.uid())
  AND NOT EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = chat_id
      AND c.is_group
      AND c.created_by = (select auth.uid())
  )
);

CREATE OR REPLACE FUNCTION private.chat_members_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role
    AND current_setting('snootchat.group_owner_transfer', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Membership role cannot be changed directly';
  END IF;

  IF NEW.chat_id IS DISTINCT FROM OLD.chat_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Membership identity cannot be changed';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status <> 'pending'
       OR NEW.status NOT IN ('accepted','declined')
       OR OLD.user_id IS DISTINCT FROM COALESCE(auth.uid(), OLD.user_id) THEN
      RAISE EXCEPTION 'Invalid invite status transition';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_group_chat(target_chat_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  group_chat public.chats%ROWTYPE;
  membership_status text;
  heir_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to leave a group';
  END IF;

  SELECT c INTO group_chat
  FROM public.chats c
  WHERE c.id = target_chat_id
  FOR UPDATE;

  IF NOT FOUND OR NOT group_chat.is_group THEN
    RAISE EXCEPTION 'Group not found';
  END IF;

  SELECT m.status INTO membership_status
  FROM public.chat_members m
  WHERE m.chat_id = target_chat_id
    AND m.user_id = auth.uid();

  IF membership_status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'Only accepted members can leave a group';
  END IF;

  IF group_chat.created_by = auth.uid() THEN
    SELECT m.user_id INTO heir_id
    FROM public.chat_members m
    WHERE m.chat_id = target_chat_id
      AND m.status = 'accepted'
      AND m.user_id <> auth.uid()
    ORDER BY m.created_at, m.user_id
    LIMIT 1;

    IF heir_id IS NULL THEN
      RAISE EXCEPTION 'You are the only accepted member. Delete the group instead.';
    END IF;

    PERFORM set_config('snootchat.group_owner_transfer', 'on', true);

    UPDATE public.chats
    SET created_by = heir_id, updated_at = now()
    WHERE id = target_chat_id;

    UPDATE public.chat_members
    SET role = 'owner'
    WHERE chat_id = target_chat_id
      AND user_id = heir_id;
  END IF;

  DELETE FROM public.chat_members
  WHERE chat_id = target_chat_id
    AND user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.leave_group_chat(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_group_chat(uuid) TO authenticated, service_role;