ALTER POLICY "avatars read" ON storage.objects
TO authenticated
USING (
  bucket_id = 'avatars'
  AND (SELECT auth.uid()) IS NOT NULL
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.avatar_url = storage.objects.name
        AND p.id::text = (storage.foldername(storage.objects.name))[1]
        AND (p.id = (SELECT auth.uid()) OR private.shares_chat_with(p.id, (SELECT auth.uid())))
    )
  )
);
COMMENT ON POLICY "avatars read" ON storage.objects IS 'Private avatar reads: own upload folder, or current avatar of an authorized chat/invitation profile. Profile RLS also applies.';