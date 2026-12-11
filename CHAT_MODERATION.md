# Chat moderation setup

Typing `carnetty` into the match-chat composer and submitting it enables moderator controls for that browser session. The word is not sent as a chat message. Delete buttons then appear beside comments. With shared KV chat storage configured, successful removals are persisted and disappear for other viewers on their next chat refresh; without KV, the app falls back to instance-local memory.

To enable deletion, configure the server environment variable `CHAT_MODERATION_KEY` with the value `carnetty` in the hosting provider, then redeploy. The delete endpoint fails closed when this setting is missing.

**Security note:** this is a lightweight convenience gate, not private administrator authentication. The trigger must be present in the client UI, so site visitors and repository collaborators can discover it; matching it in a server environment variable does not make the phrase secret. Do not rely on this gate for sensitive or abuse-resistant moderation. A production-strength setup would use authenticated moderator accounts and role checks.
