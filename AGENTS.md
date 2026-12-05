<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- The authenticated layout owns the desktop navigation rail; the chats layout owns the shared chat list and child outlet so conversations retain list navigation.
- Use the shared ChatsPanel for chat list, search, requests, and new-chat actions; keep these existing data operations together to avoid divergent desktop and mobile behavior.
- Store image messages as private chat-images paths in attachment_path, not encoded text bodies; signed URLs preserve member access and native GIF playback.
- Avatar reads must be restricted to the caller's upload folder or the current avatar of an authorized chat/invitation profile and use fresh uncached authenticated downloads, never signed links; this prevents browsing unrelated photos or reusing shared links after access ends.
- Keep appearance in the profile and apply it through the root AppearanceProvider; this gives all screens and notifications the same account-synced theme.
- Group exits use the atomic leave_group_chat RPC; deletion uses the owner-verified deleteMyGroup server function so ownership handoff and private media cleanup cannot be bypassed by the UI.
