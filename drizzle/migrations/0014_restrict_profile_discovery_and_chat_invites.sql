CREATE OR REPLACE FUNCTION public.search_profiles(_q text)
RETURNS TABLE (id uuid, username text, display_name text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT
    p.id,
    p.username,
    CASE
      WHEN p.id = auth.uid() OR private.shares_chat_with(p.id, auth.uid()) THEN p.display_name
      ELSE p.username
    END AS display_name,
    CASE
      WHEN p.id = auth.uid() OR private.shares_chat_with(p.id, auth.uid()) THEN p.avatar_url
      ELSE NULL
    END AS avatar_url
  FROM public.profiles p
  WHERE auth.uid() IS NOT NULL
    AND length(coalesce(_q, '')) >= 1
    AND p.id <> auth.uid()
    AND lower(p.username) LIKE (replace(replace(replace(lower(_q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ORDER BY p.username
  LIMIT 20;
$$;
REVOKE ALL ON FUNCTION public.search_profiles(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.find_profile_by_username(_username text)
RETURNS TABLE (id uuid, username text, display_name text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT
    p.id,
    p.username,
    CASE
      WHEN p.id = auth.uid() OR private.shares_chat_with(p.id, auth.uid()) THEN p.display_name
      ELSE p.username
    END AS display_name,
    CASE
      WHEN p.id = auth.uid() OR private.shares_chat_with(p.id, auth.uid()) THEN p.avatar_url
      ELSE NULL
    END AS avatar_url
  FROM public.profiles p
  WHERE auth.uid() IS NOT NULL
    AND p.username = lower(_username)
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_profile_by_username(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_profile_by_username(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_chat_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.is_group IS DISTINCT FROM OLD.is_group
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Chat identity cannot be changed';
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by
    AND current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Chat ownership cannot be transferred by a member';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_chat_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_chat_update ON public.chats;
CREATE TRIGGER guard_chat_update
BEFORE UPDATE ON public.chats
FOR EACH ROW EXECUTE FUNCTION public.guard_chat_update();

DROP POLICY "Accepted members update chat" ON public.chats;
CREATE POLICY "Accepted members update chat"
ON public.chats FOR UPDATE TO authenticated
USING (private.is_chat_accepted(id, auth.uid()))
WITH CHECK (private.is_chat_accepted(id, auth.uid()));

DROP POLICY "Add members to chat" ON public.chat_members;
CREATE POLICY "Add members to chat"
ON public.chat_members FOR INSERT TO authenticated
WITH CHECK (
  private.is_chat_accepted(chat_id, auth.uid())
  AND user_id <> auth.uid()
  AND status = 'pending'
  AND role = 'member'
  AND invited_by = auth.uid()
);
