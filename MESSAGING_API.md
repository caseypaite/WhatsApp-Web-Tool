# Messaging API Reference

This document covers every backend endpoint that sends or manages WhatsApp messages: the external **Gateway API** (`/api/v1/*`) meant for integrations, and the **Dashboard/Session API** (`/api/whatsapp/*`) that the web app itself uses and that also accepts API-key auth.

Route sources:
- `backend/src/routes/api.v1.js`
- `backend/src/routes/whatsapp.routes.js`
- `backend/src/controllers/whatsapp.controller.js`
- `backend/src/middleware/auth.middleware.js`

## 1. Authentication

Every route below requires the `authenticate` middleware. It checks credentials in this order and stops at the first match:

| # | Method | Header | Who it identifies | Roles granted |
|---|--------|--------|--------------------|----------------|
| 1 | Simple auth (dev only, `NODE_ENV !== 'production'`) | `x-simple-auth: <SIMPLE_AUTH_PASSWORD>` | root admin | `Admin` |
| 2 | Full-access API key | `x-api-key: <settings.api_key>` | root admin | `Admin` |
| 3 | User-owned messaging API key | `x-api-key: <key>` | the user who created it | `User`, `MessagingOnly` (scoped to that user's own linked WhatsApp session) |
| 4 | Named messaging-only API key | `x-api-key: <key>` | admin-managed named key | `MessagingOnly` (operates on the **root** session) |
| 5 | Legacy messaging API key | `x-api-key: <settings.messaging_api_key>` | deprecated single key | `MessagingOnly` (root session) |
| 6 | JWT | `Authorization: Bearer <token>` or `token` cookie | logged-in web user | whatever roles are on the account |

If `x-api-key` is present but doesn't match anything, the request is rejected with `401` before JWT is even considered — you cannot mix `x-api-key` and `Authorization`.

Every successful auth attaches response headers you can use for debugging: `x-wawat-auth-type`, `x-wawat-auth-user-id`, `x-wawat-auth-email`, `x-wawat-auth-roles`, `x-wawat-auth-api-key-name`, `x-wawat-auth-api-key-id`.

### Getting a key

- **User-owned key** (recommended for per-user integrations): log in → **My Profile → API Access** → create a key. Backed by `POST /api/user/api-keys`. Messages sent with it go out through *that user's own linked WhatsApp number*, not the root account.
- **Admin-managed named key** (for platform-wide integrations not tied to one user): **Admin Settings → Messaging API Keys**. Backed by `POST /api/settings/messaging-api-keys`. Messages go out through the **root** WhatsApp session.

### Role gate: `MessagingOnly`

Routes protected with `checkRole(['MessagingOnly'])` accept either a `MessagingOnly` or an `Admin` role — Admin always implies messaging access.

### Session targeting

`resolveWhatsappTarget` (in `whatsapp-session-resolver.js`) decides which WhatsApp session a request actually uses:

- If the caller is a non-admin user (or a user-owned API key), the request is always scoped to **that user's own** linked WhatsApp session.
- If the caller is `Admin`, requests default to the **root** session, unless a `userId` is supplied in the query string or JSON body — in that case the request targets that specific user's session (admin impersonation for support/ops use).

## 2. Gateway API — `/api/v1` (recommended for external integrations)

Base path: `/api/v1`. All routes require `authenticate` + `checkRole(['MessagingOnly'])`.

### `GET /api/v1/status`
Returns the connection status of the resolved WhatsApp session.

```
GET /api/v1/status
x-api-key: <key>
```

```json
{ "status": "CONNECTED", "ready": true, "me": { "wid": { "user": "9199..." } } }
```

If the underlying client reports not-ready while the stored status still says `CONNECTED`, the response is corrected to `AUTHENTICATING` before being sent.

### `GET /api/v1/channels`
Lists every channel the resolved session's account is subscribed to, including ones it only follows.

```
GET /api/v1/channels
x-api-key: <key>
```

```json
{
  "success": true,
  "count": 1,
  "channels": [
    {
      "id": "120363XXXXXXXXXXXX@newsletter",
      "name": "Community Updates",
      "role": "subscriber",
      "description": "News and announcements",
      "inviteLink": "https://whatsapp.com/channel/XXXXXXXXXXXX",
      "subscribersCount": 120,
      "verified": false
    }
  ]
}
```

- `id` is the value to pass as `channelId` to `/api/v1/message/channel`. Posting only works where `role` is `owner` or `admin`.
- `role` is `null` if WhatsApp does not report it. `description` may be empty, and `inviteLink`, `subscribersCount` and `verified` may be `null`.
- Returns `503` with a `Retry-After: 5` header if the WhatsApp client isn't ready.

### `GET /api/v1/channels/:channelId/messages`
Returns the posts of a channel the account is subscribed to, newest first, one page at a time.

```
GET /api/v1/channels/120363XXXXXXXXXXXX@newsletter/messages?limit=100
x-api-key: <key>
```

| Query | Default | Notes |
|---|---|---|
| `limit` | 50 | Posts per page, 1 to 500. |
| `before` | — | Return posts older than this `serverId`. Use `nextBefore` from the previous page. |

```json
{
  "success": true,
  "channelId": "120363XXXXXXXXXXXX@newsletter",
  "count": 1,
  "messages": [
    {
      "id": "false_120363XXXXXXXXXXXX@newsletter_XXXXXXXX",
      "serverId": 842,
      "timestamp": 1780000000,
      "type": "image",
      "fromMe": false,
      "text": "Caption or message text",
      "media": { "mimetype": "image/jpeg", "filename": null },
      "poll": null,
      "edited": false,
      "viewCount": null,
      "forwardsCount": 3
    }
  ],
  "hasMore": true,
  "nextBefore": 842
}
```

- To get **all** posts, repeat the request with `before=<nextBefore>` until `hasMore` is `false`. A page may hold fewer than `limit` posts, even none, while `hasMore` is `true`: loading older history stops after about 45 seconds per request.
- "All" means all the history WhatsApp serves to the linked session, which is not the channel's whole lifetime. In testing (December 2026) it reached back only a few weeks. To keep a longer archive, fetch regularly and store the results.
- `channelId` may be given with or without `@newsletter`.
- Deleted posts and system notifications are omitted. Media files themselves are not returned.
- `viewCount` and `forwardsCount` are `null` when WhatsApp doesn't provide them.
- Errors: `400` bad ID or query, `404` channel not in the account's subscriptions, `503` (with `Retry-After: 5`) client not ready.

### `POST /api/v1/message/single`
Direct message to one phone number or JID.

```json
{
  "number": "91XXXXXXXXXX",
  "message": "Hello from my session",
  "mediaUrl": "",
  "mediaType": "image"
}
```

- Accepts `id` as an alias for `number`.
- `message` is sent **as-is** (no branding template wrapper) since this route always passes `raw: true`.
- `mediaUrl` is optional; when present, `mediaType` selects `image` (default) | `video` | `audio` | `document`.
- Response: `{ "success": true, "messageId": "<serialized id>" }`.
- If the WhatsApp client isn't ready yet, returns `503` with a `Retry-After: 5` header.

### `POST /api/v1/message/group`
Same body shape, but the id is a group and gets `@g.us` appended automatically if you pass bare digits/JID-less id.

```json
{
  "groupId": "120363XXXXXXXXXXXX@g.us",
  "message": "Group update",
  "mediaUrl": "",
  "mediaType": "image"
}
```

`groupId` also accepts `number` or `id` as aliases.

### `POST /api/v1/message/channel`
Publishes to a WhatsApp channel/newsletter. Target gets `@newsletter` appended automatically for bare ids.

```json
{
  "channelId": "120363XXXXXXXXXXXX@newsletter",
  "message": "Channel update",
  "mediaUrl": "",
  "mediaType": "image"
}
```

`channelId` also accepts `number` or `id`.

### `POST /api/v1/broadcast`
Sends the same message to many targets of mixed type in one call.

```json
{
  "targets": [
    { "id": "91XXXXXXXXXX@c.us", "type": "individual" },
    { "id": "120363XXXXXXXXXXXX@g.us", "type": "group" },
    { "id": "120363XXXXXXXXXXXX@newsletter", "type": "channel" }
  ],
  "message": "Broadcast content",
  "mediaUrl": "",
  "mediaType": "image"
}
```

- Instead of `message`/`mediaUrl`, you can pass `templateId` to pull `content`/`media_url`/`media_type` from a saved template (`message_templates` table) — the template's content overrides any inline `message`/`mediaUrl`.
- Sends are attempted sequentially per target; one failure doesn't stop the rest.
- Response always `200` with a per-target breakdown:
```json
{ "success": true, "results": { "success": ["91XXXXXXXXXX@c.us"], "failed": [{ "id": "...", "error": "..." }] } }
```

### `POST /api/v1/poll`
Sends a native WhatsApp poll.

```json
{
  "chatId": "91XXXXXXXXXX@c.us",
  "question": "Are you ready?",
  "options": ["Yes", "No"],
  "allowMultiple": false
}
```

`chatId` must already be a full JID (no auto-suffixing here). Response: `{ "success": true, "messageId": "<id>" }`.

## Channel webhooks (root admin managed)

Forwards each new post of a selected channel to a remote HTTP endpoint. A webhook watches either the **root** WhatsApp account or a **user-linked** session (the number a user linked in the app). Manage them in **Admin Dashboard → WhatsApp → Channel Webhooks**, or through these routes. All require the `Admin` role (an admin login or the full-access API key); messaging-only keys and ordinary users get `403`.

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/api/v1/channel-webhooks` | — | List webhooks and their delivery state. Query `userId=<id>` or `userId=root` to filter by session. |
| POST | `/api/v1/channel-webhooks` | `{ channelId, url, authorization?, enabled?, userId? }` | Create one. Without `userId` it watches the root account; with it, that user's linked session, which must be running now. The response includes the signing `secret`, shown only here and on rotation. |
| PUT | `/api/v1/channel-webhooks/:id` | `{ url?, authorization?, enabled?, rotateSecret?, skipBacklog? }` | Change one. An empty `authorization` removes it. |
| DELETE | `/api/v1/channel-webhooks/:id` | — | Delete one. |
| POST | `/api/v1/channel-webhooks/:id/test` | — | Send a sample `channel.test` event now. |

Get channel IDs from `GET /api/v1/channels`, adding `?userId=<id>` for a user-linked session. Each webhook stays with the session it was created for, and is deleted if that user is deleted.

### The request your endpoint receives

`POST` with a JSON body:

```json
{
  "event": "channel.message",
  "deliveryId": "3:false_120363XXXXXXXXXXXX@newsletter_XXXXXXXX",
  "webhookId": 3,
  "sentAt": "2026-12-06T10:00:00.000Z",
  "account": { "id": "91XXXXXXXXXX@c.us", "type": "root", "userId": null },
  "channel": { "id": "120363XXXXXXXXXXXX@newsletter", "name": "Community Updates", "role": "owner", "inviteLink": "https://whatsapp.com/channel/XXXX" },
  "message": {
    "id": "false_120363XXXXXXXXXXXX@newsletter_XXXXXXXX", "serverId": 843, "timestamp": 1780000000,
    "type": "chat", "fromMe": false, "text": "Hello", "media": null, "poll": null,
    "edited": false, "viewCount": null, "forwardsCount": null
  }
}
```

| Header | Value |
|---|---|
| `X-WAWAT-Event` | `channel.message` or `channel.test` |
| `X-WAWAT-Delivery` | Same as `deliveryId` |
| `X-WAWAT-Timestamp` | Unix seconds when sent |
| `X-WAWAT-Signature` | `sha256=` + hex HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the signing secret |
| `Authorization` | The configured `authorization` value, if any |

### Delivery rules

- Only posts made after the webhook is created are sent, including your own posts on channels you own.
- `account.type` is `root` or `user`; for a user session `account.userId` is that user's ID.
- While the watched session is not running, nothing is sent and nothing fails; delivery resumes when it reconnects.
- Posts are sent one at a time, oldest first. Reply with any `2xx` within 10 seconds. Redirects are not followed.
- A failed post is retried with growing delays (30 seconds, doubling, up to 1 hour) and holds back the posts after it. Use `skipBacklog` to drop everything pending.
- Delivery is at least once: ignore a `deliveryId` you have already handled.
- New posts are picked up on arrival, with a check every 60 seconds as a fallback. Posts missed during downtime are sent afterwards, as far back as WhatsApp still serves the channel's history.
- Posts made while a webhook is disabled are not sent. Edits and deletions are not reported. Media files are not included.
- The URL must resolve to a public address. Private, loopback and container-network addresses are blocked.

## Group messages

`GET /api/v1/groups/:groupId/messages?limit=50&before=<nextBefore>` returns a group's messages, newest first (`limit` 1–500).

- **Access:** a user messaging key or login reads groups of that user's own linked session. Reading the **root** account's groups needs `Admin`; shared messaging-only keys get `403`. An admin may add `userId=<id>` to read a user's session.
- **Paging:** pass `nextBefore` back as `before` (URL-encoded) until `hasMore` is `false`.
- **History:** only what WhatsApp makes available to the linked session.
- **Errors:** `404` the account has no such group chat, `503` session not ready.

```json
{
  "success": true, "groupId": "120363XXXXXXXXXXXX@g.us", "groupName": "Team", "count": 1,
  "messages": [{
    "id": "false_120363XXXXXXXXXXXX@g.us_3EB0XXXX_91XXXXXXXXXX@c.us",
    "timestamp": 1796551200, "type": "chat", "fromMe": false,
    "sender": { "id": "91XXXXXXXXXX@c.us", "phone": "91XXXXXXXXXX", "name": "Asha" },
    "text": "Hello", "media": null, "poll": null, "edited": false
  }],
  "hasMore": true, "nextBefore": "1796551200:false_120363XXXXXXXXXXXX@g.us_3EB0XXXX_91XXXXXXXXXX@c.us"
}
```

`sender.phone` is `null` for members whose number WhatsApp hides (`...@lid`).

## Group webhooks (root admin managed)

Forwards each new message of a selected group to a remote HTTP endpoint. Manage them in **Admin Dashboard → WhatsApp → Group Webhooks**, or through these routes. All routes require the `Admin` role.

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/api/v1/group-webhooks` | — | List webhooks, delivery state and `queuedCount`. Filter with `userId=<id>` or `userId=root`. |
| POST | `/api/v1/group-webhooks` | `{ groupId, url, authorization?, enabled?, userId? }` | Create one. The watched session must be running. The signing `secret` is returned only here and on rotation. |
| PUT | `/api/v1/group-webhooks/:id` | `{ url?, authorization?, enabled?, rotateSecret?, skipBacklog? }` | Change one. Disabling or `skipBacklog` discards queued messages. |
| DELETE | `/api/v1/group-webhooks/:id` | — | Delete one. |
| POST | `/api/v1/group-webhooks/:id/test` | — | Send a sample `group.test` event now. |

Requests are signed, authorised and retried like channel webhooks (same `X-WAWAT-*` headers). The body has `event` (`group.message`), `deliveryId`, `webhookId`, `sentAt`, `account`, `group: { id, name }` and `message` (the shape shown above).

- Messages are sent one at a time, oldest first, **at least once**; de-duplicate on `deliveryId`.
- Your own messages in the group are included (`fromMe: true`).
- Undelivered messages are stored in the database until accepted, up to 1000 per webhook; the oldest are then dropped.
- Messages that arrive while the session or server is offline **may be missed**. Use the read endpoint to backfill.
- Edits, deletions and media files are not sent.

## 3. Dashboard / Session API — `/api/whatsapp`

Base path: `/api/whatsapp`. This is what the web app itself calls; it accepts the same API-key auth as the gateway, or a JWT/session cookie. It's a superset of the gateway plus session and group/channel management.

### Messaging endpoints (same behavior as their `/api/v1` counterparts)

| Method | Path | Notes |
|---|---|---|
| POST | `/send-message` | Same as `/api/v1/message/single` (raw message, no branding wrapper). |
| POST | `/broadcast` | Same as `/api/v1/broadcast`. |
| POST | `/poll` | Same as `/api/v1/poll`. |
| POST | `/group/message` | Same as `/api/v1/message/group`. |
| POST | `/channel/post` | Same as `/api/v1/message/channel`. |
| POST | `/send-test` | Body: `{ "number", "message" }`. Unlike the routes above, this one is **not** raw — the message gets wrapped in the platform's branded template (`🏛️ SITE NAME ... _System generated notification_`) before sending. Intended for connection-test/sanity checks, not production sends. |

### Session & connection management

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/status` | any authenticated user | Connection status for the resolved session. |
| GET | `/session/logs?limit=` | any authenticated user | Session lifecycle log (default 50, capped at 100). |
| POST | `/session/start` | any authenticated user | Starts/initializes the resolved session. |
| GET | `/chats` | any authenticated user | List chats visible to the session. |
| GET | `/contacts` | any authenticated user | List contacts visible to the session. |
| POST | `/logout` | any authenticated user | Disconnects the resolved session. |
| POST | `/reinitialize` | `Admin` | Force-reinitializes the **root** session only. |
| POST | `/request-pairing-code` | any authenticated user | Body: `{ "phoneNumber" }`. Returns a linking pairing code instead of a QR. |

### Group & channel management (`checkWhatsappPermission`)

Admin has unconditional access. Non-admins only pass for actions on a session they own, or — for global/root-session group actions — if the acting user is a DB-recorded `ADMIN` member of that group.

| Method | Path | Body | Purpose |
|---|---|---|---|
| POST | `/groups` | `{ name, participants[] }` | Create a group. |
| POST | `/channels` | `{ name, description }` | Create a channel. |
| GET | `/groups/:id/metadata` | — | Fetch group metadata. |
| POST | `/groups/:id/promote` | `{ participantId }` | Promote participant to group admin. |
| POST | `/groups/:id/demote` | `{ participantId }` | Demote a group admin. |
| POST | `/groups/:id/remove` | `{ participantId }` | Remove a participant. |
| POST | `/groups/:id/add` | `{ participantId }` | Add a participant. |
| GET | `/groups/:id/join-requests` | — | List pending join requests. |
| POST | `/groups/:id/approve` | `{ participantId }` | Approve a join request. |
| POST | `/groups/:id/reject` | `{ participantId }` | Reject a join request. |
| POST | `/groups/:id/toggle-greetings` | `{ enabled? }` | Toggle the auto-greeting bot for a group; omit `enabled` to flip current state. |
| POST | `/request-delete-otp` | — | Sends a WhatsApp OTP to the session's own number, required before deleting a group/channel. |
| POST | `/confirm-delete` | `{ id, type, otp }` | `type` is `'group'` or `'channel'`; deletes after OTP verification. |

## 4. Target ID formats

You can pass either a bare phone number or a full WhatsApp JID:

- **Individual**: 10-digit numbers are assumed to be Indian and get `91` prepended automatically (see `normalizePhoneNumber` in `backend/src/utils/validators.js`); any other digit string is used as-is. A bare number is suffixed with `@c.us`.
- **Group**: bare id gets `@g.us` appended.
- **Channel/newsletter**: bare id gets `@newsletter` appended.
- You can always skip auto-suffixing by passing the fully-qualified JID yourself (e.g. `120363XXXXXXXXXXXX@g.us`).

## 5. Media

Set `mediaUrl` (must be a public `http(s)` URL) and optionally `mediaType` (`image` default, `video`, `audio`, `document`, `text`). The server resolves the URL's DNS and **blocks it if it resolves to a private/loopback/link-local address** (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 127.0.0.0/8, 169.254.0.0/16, or any non-global IPv6 scope) to prevent SSRF — such requests fail with `Security Error: Potential SSRF attempt blocked.`

## 6. Errors

| Status | When |
|---|---|
| 400 | Missing required body fields (e.g. no `message`, no target, no `otp`). |
| 401 | No/invalid credentials. |
| 403 | Authenticated but missing the required role or session ownership (`checkRole` / `checkWhatsappPermission`). |
| 503 | WhatsApp client not ready yet (`message/single`, `send-message` and the `channels` reads only); response includes `Retry-After: 5`. |
| 500 | Unhandled error from the WhatsApp client/service; body is `{ "error": "<message>" }`. |

## 7. Rate limiting

All `/api/*` routes (gateway and dashboard included) share one IP-based limiter: **1500 requests / 15 minutes**. Once exceeded, requests get `429`-style throttling with `{ "error": "High traffic detected node-side. Access restricted for 15 minutes." }`.

## 8. Example

```bash
curl -X POST https://<host>/api/v1/message/single \
  -H "x-api-key: $MESSAGING_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"number":"91XXXXXXXXXX","message":"Your OTP is 123456"}'
```

## 9. Related automation resources

These aren't messaging endpoints themselves (they configure things that later *result* in a message being sent) and are Admin-only, JWT-authenticated CRUD APIs — not part of the API-key gateway:

- **Templates** — `backend/src/routes/template.routes.js` (`/api/templates`): reusable message + media content referenced by `templateId` in `/broadcast`.
- **Scheduled messages** — `backend/src/routes/scheduled.routes.js` (`/api/scheduled`): queue a send for a future time; delivered by `scheduler.service.js`.
- **Responders** — `backend/src/routes/responder.routes.js` (`/api/responders`): keyword-triggered auto-replies and a phone-number blacklist for the AI/keyword responder flow.
