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
| 503 | WhatsApp client not ready yet (`message/single` and `send-message` only); response includes `Retry-After: 5`. |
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
