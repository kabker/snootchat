GRANT UPDATE ON public.message_reactions TO authenticated;

CREATE POLICY "Participants change own message reactions"
ON public.message_reactions FOR UPDATE TO authenticated
USING (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_reactions.message_id
      AND private.is_chat_accepted(m.chat_id, (select auth.uid()))
  )
)
WITH CHECK (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = message_reactions.message_id
      AND m.deleted_at IS NULL
      AND private.is_chat_accepted(m.chat_id, (select auth.uid()))
  )
);