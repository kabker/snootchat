ALTER TABLE public.message_reactions DROP CONSTRAINT message_reactions_emoji_check;
ALTER TABLE public.message_reactions
  ADD CONSTRAINT message_reactions_emoji_check CHECK (char_length(emoji) BETWEEN 1 AND 32);

DROP POLICY "Accepted members read message reactions" ON public.message_reactions;
CREATE POLICY "Accepted members read message reactions"
ON public.message_reactions FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_reactions.message_id
      AND private.is_chat_accepted(m.chat_id, (select auth.uid()))
  )
);

DROP POLICY "Accepted members add own message reactions" ON public.message_reactions;
CREATE POLICY "Accepted members add own message reactions"
ON public.message_reactions FOR INSERT TO authenticated
WITH CHECK (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_reactions.message_id
      AND m.deleted_at IS NULL
      AND private.is_chat_accepted(m.chat_id, (select auth.uid()))
  )
);

DROP POLICY "Participants remove own message reactions" ON public.message_reactions;
CREATE POLICY "Participants remove own message reactions"
ON public.message_reactions FOR DELETE TO authenticated
USING (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_reactions.message_id
      AND private.is_chat_accepted(m.chat_id, (select auth.uid()))
  )
);

CREATE INDEX message_reactions_user_id_idx ON public.message_reactions (user_id);