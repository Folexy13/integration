# Slack Integration Implementation - Complete Flow Documentation

## Table of Contents
1. [Overview](#overview)
2. [Architecture Diagram](#architecture-diagram)
3. [OAuth Connection Flow](#oauth-connection-flow)
4. [Messaging Operations](#messaging-operations)
5. [Webhook Event Processing](#webhook-event-processing)
6. [Scopes Explained](#scopes-explained)
7. [API Endpoints](#api-endpoints)
8. [Security Implementation](#security-implementation)
9. [Missing Components & Recommendations](#missing-components--recommendations)

---

## Overview

Slack integration implements a **comprehensive bidirectional communication system** that allows:
- ✅ OAuth-based authentication with Slack workspaces
- ✅ Sending/updating/deleting messages
- ✅ Receiving webhook events from Slack
- ✅ File uploads, reactions, and channel management
- ✅ Multi-tenant support with encryption
- ✅ Audit logging and event streaming via Kafka

---

## Architecture Diagram

```mermaid
graph TB
    subgraph "User Journey"
        U[User] -->|1. Initiates Connection| FE[Frontend App]
        FE -->|2. POST /integrations/slack/connect/init| BE[Backend API]
        BE -->|3. Generate Auth URL| OAuth[SlackOAuthService]
        OAuth -->|4. Return Auth URL| FE
        FE -->|5. Redirect User| SA[Slack Authorization Page]
        SA -->|6. User Approves| CB[OAuth Callback URL]
    end

    subgraph "OAuth Flow"
        CB -->|7. GET /integrations/slack/callback<br/>?code=xxx&state=yyy| OC[SlackOAuthController]
        OC -->|8. Exchange Code for Token| SL[Slack API]
        SL -->|9. Return Access Tokens| OC
        OC -->|10. Store Integration| DB[(MongoDB)]
        OC -->|11. Encrypt Tokens| SEC[SecurityService]
        OC -->|12. Redirect to Frontend| FE
    end

    subgraph "Messaging Operations"
        U2[User] -->|Send Message Request| MC[SlackMessagingController]
        MC -->|Get Bot Token| MS[SlackMessagingService]
        MS -->|Decrypt Token| SEC
        MS -->|POST /chat.postMessage| SL2[Slack API]
        SL2 -->|Message Sent| MS
        MS -->|Audit Log| AUD[AuditService]
    end

    subgraph "Webhook Events"
        SL3[Slack Events] -->|POST /webhooks/slack/:tenantId| WC[SlackWebhookController]
        WC -->|Verify Signature| WS[SlackWebhookService]
        WS -->|Store Raw Payload| S3[S3 Storage]
        WS -->|Transform Event| WS
        WS -->|Publish Event| KP[Kafka Producer]
        WS -->|Log Webhook| DB
        WS -->|Audit Trail| AUD
    end

    style U fill:#e1f5ff
    style U2 fill:#e1f5ff
    style SA fill:#4A15
    style SL fill:#4A15
    style SL2 fill:#4A15
    style SL3 fill:#4A15
    style DB fill:#13aa52
    style S3 fill:#ff9900
    style KP fill:#231f2
```

---

## OAuth Connection Flow

### Step-by-Step Process

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Backend
    participant SlackOAuth
    participant SlackAPI
    participant Database
    participant Security

    User->>Frontend: Click "Connect Slack"
    Frontend->>Backend: POST /integrations/slack/connect/init<br/>Headers: x-tenant-id, x-user-id
    Backend->>SlackOAuth: generateAuthUrl(userId, tenantId, scopes)
    SlackOAuth->>SlackOAuth: Encrypt state with user context
    SlackOAuth-->>Backend: Return authUrl & state
    Backend-->>Frontend: { authUrl, state }
    Frontend->>User: Redirect to Slack OAuth
    User->>SlackAPI: Authorize App
    SlackAPI->>Backend: GET /callback?code=xxx&state=yyy
    Backend->>SlackOAuth: handleCallback(code, state)
    SlackOAuth->>SlackOAuth: Decrypt & validate state
    SlackOAuth->>SlackAPI: POST oauth.v2.access<br/>(exchange code for token)
    SlackAPI-->>SlackOAuth: Access tokens & team info
    SlackOAuth->>Security: Encrypt bot token
    SlackOAuth->>Security: Encrypt user token
    SlackOAuth->>Database: Store Integration document
    SlackOAuth-->>Backend: Integration created
    Backend->>Frontend: Redirect with success
    Frontend->>User: Show success message
```

### What Happens During Connection

#### 1. **Initialization** (`POST /integrations/slack/connect/init`)
```typescript
// Request
Headers: {
  "x-tenant-id": "tenant-123",
  "x-user-id": "user-456"
}

// Response
{
  "authUrl": "https://slack.com/oauth/v2/authorize?client_id=...&scope=...&state=...",
  "state": "encrypted_state_string"
}
```

**What happens:**
- Encrypts user context (userId, tenantId, timestamp) into state parameter for CSRF protection
- Generates Slack OAuth URL with required scopes
- State is encrypted using AES-256-CBC encryption

#### 2. **User Authorization** (Slack's OAuth Page)
- User sees permission request for all scopes
- User clicks "Allow" or "Deny"
- Slack redirects back to  callback URL

#### 3. **Callback Processing** (`GET /integrations/slack/callback`)
```typescript
// Slack redirects to:
GET /integrations/slack/callback?code=1234567890&state=encrypted_state

// Backend processes:
1. Decrypts state → extracts userId, tenantId
2. Exchanges code for tokens via Slack API
3. Receives:
   - Bot Access Token (xoxb-...)
   - User Access Token (xoxp-...)
   - Team info
   - Authorized scopes
4. Encrypts tokens using SecurityService
5. Stores in MongoDB Integration collection
6. Generates webhook secret for event verification
7. Creates webhook URL: /webhooks/slack/:tenantId
```

#### 4. **Integration Document Created**
```json
{
  "id": "uuid",
  "tenantId": "tenant-123",
  "name": "Slack - My Workspace",
  "type": "slack",
  "config": {
    "apiUrl": "https://slack.com/api",
    "webhookUrl": "http://localhost:7000/webhooks/slack/tenant-123",
    "credentials": {
      "token": "encrypted_bot_token"
    },
    "options": {
      "webhookSecret": "encrypted_webhook_secret",
      "userToken": "encrypted_user_token",
      "scopes": ["channels:read", "chat:write", ...],
      "tokenType": "bot",
      "botUserId": "U01234567",
      "appId": "A01234567",
      "teamId": "T01234567",
      "teamName": "My Workspace",
      "incomingWebhook": { ... }
    }
  },
  "enabledEvents": [
    "message.channels",
    "message.groups",
    "message.im",
    "message.mpim",
    "app_mention",
    "channel_created",
    "channel_deleted",
    "channel_rename",
    "member_joined_channel",
    "member_left_channel",
    "reaction_added",
    "reaction_removed",
    "team_join",
    "user_change"
  ],
  "active": true,
  "metadata": {
    "userId": "user-456",
    "teamId": "T01234567",
    "teamName": "My Workspace",
    "slackUserId": "U98765432",
    "botUserId": "U01234567",
    "appId": "A01234567",
    "connectedAt": "2024-01-01T00:00:00.000Z",
    "webhookSecret": "unencrypted_for_verification",
    "incomingWebhookUrl": "https://hooks.slack.com/services/...",
    "incomingWebhookChannel": "#general",
    "incomingWebhookChannelId": "C01234567"
  }
}
```

### Does It Create a Slack App?

**NO**,  implementation **does NOT create a Slack app automatically**. Here's what happens:

#### You Must Pre-Create the Slack App:
1. **Manually create app** at https://api.slack.com/apps
2. **Configure OAuth settings** with callback URL
3. **Set required scopes** in the app configuration
4. **Enable Event Subscriptions** and set webhook URL
5. **Get Client ID and Secret** and add to environment variables

implementation uses **OAuth 2.0 with an existing Slack app** that you've already created. The OAuth flow connects users to pre-existing app.

---

## Messaging Operations

### Send Message Flow

```mermaid
sequenceDiagram
    participant User
    participant Controller
    participant Service
    participant Security
    participant SlackAPI
    participant Audit

    User->>Controller: POST /integrations/slack/messages<br/>{channel, text, blocks}
    Controller->>Service: sendMessage(userId, tenantId, data)
    Service->>Service: getAuthContext()
    Service->>Database: Find active integration
    Service->>Security: Decrypt bot token
    Security-->>Service: Decrypted token
    Service->>SlackAPI: POST /chat.postMessage<br/>Bearer token
    SlackAPI-->>Service: {ok: true, ts, channel}
    Service->>Audit: Log message sent event
    Service-->>Controller: Success response
    Controller-->>User: {success: true, ts, channel}
```

### Available Message Operations

#### 1. **Send Message**
```typescript
POST /integrations/slack/messages
Headers: {
  "x-tenant-id": "tenant-123",
  "x-user-id": "user-456"
}
Body: {
  "channel": "C01234567",  // Channel ID or name
  "text": "Hello, World!",
  "blocks": [...],  // Optional: Block Kit blocks
  "thread_ts": "1234567890.123456"  // Optional: Reply in thread
}

// Response
{
  "success": true,
  "message": { ... },
  "channel": "C01234567",
  "ts": "1234567890.123456"  // Message timestamp (unique ID)
}
```

**Required Scope:** `chat:write`

#### 2. **Update Message**
```typescript
PUT /integrations/slack/messages
Body: {
  "channel": "C01234567",
  "ts": "1234567890.123456",  // Original message timestamp
  "text": "Updated message"
}
```

**Required Scope:** `chat:write`

#### 3. **Delete Message**
```typescript
DELETE /integrations/slack/messages
Body: {
  "channel": "C01234567",
  "ts": "1234567890.123456"
}
```

**Required Scope:** `chat:write`

#### 4. **Get Channels**
```typescript
GET /integrations/slack/messages/channels?excludeArchived=true

// Response
{
  "success": true,
  "channels": [
    {
      "id": "C01234567",
      "name": "general",
      "isChannel": true,
      "isPrivate": false,
      "isArchived": false,
      "isMember": true,
      "numMembers": 42,
      "topic": "Company-wide announcements",
      "purpose": "This channel is for team-wide communication",
      "created": 1234567890
    }
  ]
}
```

**Required Scopes:** `channels:read` (public), `groups:read` (private)

#### 5. **Get Channel History**
```typescript
GET /integrations/slack/messages/channels/C01234567/history?limit=100

// Response
{
  "success": true,
  "messages": [...],
  "hasMore": false,
  "pinCount": 2
}
```

**Required Scopes:** 
- `channels:history` (public channels)
- `groups:history` (private channels)
- `im:history` (direct messages)
- `mpim:history` (group DMs)

#### 6. **Get Users**
```typescript
GET /integrations/slack/messages/users

// Response
{
  "success": true,
  "users": [
    {
      "id": "U01234567",
      "name": "john.doe",
      "realName": "John Doe",
      "displayName": "John",
      "email": "john@company.com",
      "isBot": false,
      "isAdmin": false,
      "isOwner": false,
      "deleted": false,
      "avatar": "https://...",
      "timezone": "America/Los_Angeles"
    }
  ]
}
```

**Required Scope:** `users:read`

#### 7. **Add Reaction**
```typescript
POST /integrations/slack/messages/reactions
Body: {
  "channel": "C01234567",
  "timestamp": "1234567890.123456",
  "name": "thumbsup"  // Emoji name without colons
}
```

**Required Scope:** `reactions:write`

#### 8. **Upload File**
```typescript
POST /integrations/slack/files/upload
Body: {
  "channels": ["C01234567"],
  "filename": "document.pdf",
  "file": <Buffer>,
  "initial_comment": "Here's the document",
  "title": "Important Document"
}
```

**Required Scope:** `files:write`

---

## Webhook Event Processing

### Webhook Flow

```mermaid
sequenceDiagram
    participant Slack
    participant Controller
    participant Service
    participant Storage
    participant Kafka
    participant Database
    participant Audit

    Slack->>Controller: POST /webhooks/slack/:tenantId<br/>{type: "event_callback", event: {...}}
    Controller->>Service: processWebhook(tenantId, headers, payload)
    
    alt URL Verification
        Service-->>Slack: {challenge: "..."}
    end
    
    Service->>Service: verifySlackSignature()
    Service->>Database: Find integration by teamId
    Service->>Service: Check if event type is enabled
    Service->>Database: Create WebhookIngress document
    Service->>Storage: Store payload to S3
    Service->>Service: transformWebhookPayload()
    Service->>Kafka: Publish integration event
    Service->>Database: Update webhook status to "processed"
    Service->>Audit: Log webhook processing
    Service-->>Controller: {success: true, webhookId, eventType}
    Controller-->>Slack: HTTP 200 OK
```

### Webhook Events Handled

implementation listens for these events:

| Event Type | Description | Transformation |
|------------|-------------|----------------|
| `message.channels` | Message posted in public channel | Extracts text, user, channel, blocks, files |
| `message.groups` | Message posted in private channel | Same as above |
| `message.im` | Direct message | Same as above |
| `message.mpim` | Group direct message | Same as above |
| `app_mention` | Bot mentioned in message | Extracts mention text, user, channel |
| `channel_created` | Channel created | Extracts channel ID, name, creator |
| `channel_deleted` | Channel deleted | Extracts channel ID |
| `channel_rename` | Channel renamed | Extracts old/new names |
| `member_joined_channel` | User joined channel | Extracts user, channel, inviter |
| `member_left_channel` | User left channel | Extracts user, channel |
| `reaction_added` | Reaction added to message | Extracts reaction name, user, message |
| `reaction_removed` | Reaction removed | Same as above |
| `team_join` | New user joined workspace | Extracts user profile |
| `user_change` | User profile changed | Extracts updated profile |

### Event Payload Transformation Example

```typescript
// Raw Slack payload
{
  "type": "event_callback",
  "team_id": "T01234567",
  "event_id": "Ev01234567",
  "event_time": 1234567890,
  "event": {
    "type": "message",
    "user": "U01234567",
    "text": "Hello!",
    "ts": "1234567890.123456",
    "channel": "C01234567",
    "channel_type": "channel"
  }
}

// Transformed for Kafka
{
  "eventType": "message",
  "timestamp": "2024-01-01T00:00:00.000Z",
  "eventId": "Ev01234567",
  "integration": {
    "id": "integration-uuid",
    "name": "Slack - My Workspace",
    "type": "slack",
    "teamId": "T01234567",
    "teamName": "My Workspace"
  },
  "message": {
    "type": "message",
    "text": "Hello!",
    "user": "U01234567",
    "channel": "C01234567",
    "channelType": "channel",
    "ts": "1234567890.123456",
    "threadTs": null,
    "blocks": null,
    "attachments": null,
    "files": null,
    "edited": null,
    "hidden": false,
    "botId": null
  },
  "rawEvent": { ... }
}
```

### Webhook Security

```typescript
// Verification process
1. Extract signature from header: x-slack-signature
2. Extract timestamp from header: x-slack-request-timestamp
3. Check timestamp is within 5 minutes (prevent replay attacks)
4. Compute expected signature:
   sigBaseString = `v0:${timestamp}:${requestBody}`
   expectedSignature = `v0=${HMAC-SHA256(sigBaseString, signingSecret)}`
5. Compare signatures using timing-safe comparison
```

---

## Scopes Explained

### Bot Token Scopes (Currently Configured)

| Scope | What It Does | Used For |
|-------|--------------|----------|
| ✅ `channels:read` | View basic info about public channels | Getting channel list, checking channel details |
| ✅ `channels:write.invites` | Invite users to public channels | Adding bot/users to channels |
| ✅ `chat:write` | Send messages as the bot | Posting messages, updating, deleting |
| ✅ `users:read` | View people in workspace | Getting user list, user profiles |
| ✅ `channels:history` | View messages in public channels | Reading channel message history |
| ✅ `groups:history` | View messages in private channels | Reading private channel messages |
| ✅ `im:read` | View basic info about DMs | Listing DM conversations |
| ✅ `im:history` | View messages in DMs | Reading direct messages |
| ✅ `mpim:read` | View basic info about group DMs | Listing group DM conversations |
| ✅ `mpim:history` | View messages in group DMs | Reading group direct messages |

### User Token Scopes (Currently Configured)

| Scope | What It Does | Used For |
|-------|--------------|----------|
| ✅ `identity.basic` | View user's basic profile | Getting user's name, avatar |
| ✅ `identity.email` | View user's email address | Getting user's email |
| ✅ `identity.avatar` | View user's avatar | Getting user's profile picture |

---

## Missing Scopes & Recommendations

### ❌ **Missing Bot Scopes** (Consider Adding)

| Scope | Purpose | Why You Need It |
|-------|---------|-----------------|
| `channels:manage` | Create, archive, rename channels | If you want to create channels programmatically |
| `groups:read` | View private channel info | To list private channels the bot is in |
| `groups:write` | Manage private channels | To post in private channels |
| `reactions:read` | View reactions on messages | To query reactions on messages |
| `reactions:write` | Add reactions to messages | ✅ **RECOMMENDED** - You have addReaction() but missing scope! |
| `files:read` | View uploaded files | To download/analyze files |
| `files:write` | Upload files | ✅ You have uploadFile() - **NEED THIS SCOPE!** |
| `pins:read` | View pinned messages | To query pinned items |
| `pins:write` | Pin/unpin messages | To manage pinned content |
| `team:read` | View workspace info | ✅ Good to have for team details |
| `usergroups:read` | View user groups | To work with user groups |
| `reminders:read` | View reminders | If you want reminder features |
| `reminders:write` | Set reminders | If you want reminder features |
| `bookmarks:read` | View channel bookmarks | New Slack feature |
| `bookmarks:write` | Manage channel bookmarks | New Slack feature |

### 🚨 **CRITICAL: You're Missing These Scopes for Current Features**

```typescript
// code has these features:
1. addReaction() → NEEDS: reactions:write ❌
2. uploadFile() → NEEDS: files:write ❌
3. getChannels() queries private channels → NEEDS: groups:read ❌
```

### Recommended Scope Configuration

```typescript
// Update in oauth/service.ts
const botScopes = [
  // Channel access
  'channels:read',
  'channels:history',
  'channels:manage',  // Add if creating channels
  
  // Private channel access
  'groups:read',      // ⭐ ADD THIS
  'groups:history',
  'groups:write',     // ⭐ ADD THIS if posting to private channels
  
  // Messaging
  'chat:write',
  'chat:write.public',  // Post in channels without joining
  
  // Direct messages
  'im:read',
  'im:history',
  'im:write',
  
  // Group DMs
  'mpim:read',
  'mpim:history',
  'mpim:write',
  
  // Users
  'users:read',
  'users:read.email',  // If you need emails
  
  // Reactions
  'reactions:read',
  'reactions:write',   // ⭐ ADD THIS (you use it!)
  
  // Files
  'files:read',
  'files:write',       // ⭐ ADD THIS (you use it!)
  
  // Team info
  'team:read',
  
  // Metadata
  'metadata.message:read',  // If using message metadata
];
```

---

## API Endpoints

### OAuth Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/integrations/slack/connect/init` | Initialize OAuth flow |
| GET | `/integrations/slack/callback` | OAuth callback from Slack |
| GET | `/integrations/slack/status` | Check connection status |
| POST | `/integrations/slack/disconnect` | Disconnect integration |

### Messaging Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/integrations/slack/messages` | Send message |
| PUT | `/integrations/slack/messages` | Update message |
| DELETE | `/integrations/slack/messages` | Delete message |
| GET | `/integrations/slack/messages/channels` | Get channel list |
| GET | `/integrations/slack/messages/channels/:channel/history` | Get channel history |
| GET | `/integrations/slack/messages/users` | Get user list |
| POST | `/integrations/slack/messages/reactions` | Add reaction |

### Webhook Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/webhooks/slack/:tenantId` | Receive Slack events |

---

## Security Implementation

### Token Encryption

```typescript
// Bot tokens are encrypted before storage
const encryptedBotToken = await securityService.encryptForTenant(
  botToken,
  tenantId
);

// Tokens are decrypted when needed
const decrypted = await securityService.decryptForTenant(tokenData);
```

### State Encryption (CSRF Protection)

```typescript
// State contains user context and timestamp
const state = {
  userId: "user-456",
  tenantId: "tenant-123",
  timestamp: Date.now(),
  redirectUrl: "..."
};

// Encrypted using AES-256-CBC
const encryptedState = encryptState(state);
// Format: "iv_hex:encrypted_data_hex"
```

### Webhook Signature Verification

```typescript
// Prevents unauthorized webhook calls
1. Check timestamp within 5 minutes
2. Compute HMAC-SHA256 signature
3. Use timing-safe comparison to prevent timing attacks
```

### Multi-Tenant Isolation

```typescript
// Each integration is scoped to tenant
{
  tenantId: "tenant-123",
  type: "slack",
  "metadata.userId": "user-456",
  active: true
}

// Webhooks include tenantId in URL
POST /webhooks/slack/:tenantId
```

---

## Data Flow Summary

### 1. **Connection Phase**
```
User → Frontend → Backend → Slack OAuth → User Approves 
→ Callback → Token Exchange → Encrypt & Store → Database
```

### 2. **Sending Messages**
```
User → Controller → Service → Get Integration → Decrypt Token 
→ Slack API → Audit Log → Response
```

### 3. **Receiving Events**
```
Slack Event → Webhook → Verify Signature → Find Integration 
→ Check Enabled Events → Store S3 → Transform → Kafka 
→ Update DB → Audit Log
```

---

## Missing Components & Recommendations

### 🔴 **Critical Issues**

1. **Missing Scopes for Implemented Features**
   - `reactions:write` - You have `addReaction()` method
   - `files:write` - You have `uploadFile()` method
   - `groups:read` - You query private channels

2. **No Slack App Creation Documented**
   - Need documentation on how to create the Slack app
   - Need to configure Event Subscriptions URL
   - Need to add bot to channels manually or programmatically

3. **Event Subscription URL Not Configured**
   - webhook endpoint needs to be registered in Slack app settings
   - URL: `https://domain.com/webhooks/slack/:tenantId`
   - Must be HTTPS and publicly accessible

### 🟡 **Missing Features**

1. **Message Features**
   - No scheduled messages (Slack allows this)
   - No message search functionality
   - No message editing by timestamp
   - No bulk operations

2. **Channel Management**
   - No channel creation
   - No channel archiving
   - No channel invites
   - No channel topic/purpose updates

3. **User Management**
   - No user status updates
   - No user presence information
   - No user profile updates

4. **Advanced Features**
   - No slash commands
   - No interactive components (buttons, select menus)
   - No modal/dialog support
   - No workflow builder integration
   - No app home tab

5. **File Operations**
   - Upload exists but no download
   - No file sharing to multiple channels
   - No file metadata updates

6. **Reaction Features**
   - Add reaction exists but no remove reaction
   - No get reactions for message

### 🟢 **Recommended Additions**

#### 1. **Add Missing Scopes**
```typescript
// In oauth/service.ts, update default scopes
const recommendedScopes = [
  ...existingScopes,
  'reactions:write',
  'files:write',
  'groups:read',
  'groups:write',
  'team:read',
];
```

#### 2. **Add Slash Commands Support**
```typescript
@Post('commands/:commandName')
async handleSlashCommand(
  @Param('commandName') commandName: string,
  @Body() payload: SlackSlashCommandPayload,
) {
  // Process slash command
}
```

#### 3. **Add Interactive Components**
```typescript
@Post('interactions')
async handleInteraction(
  @Body() payload: SlackInteractionPayload,
) {
  // Handle button clicks, menu selections, etc.
}
```

#### 4. **Add Message Search**
```typescript
async searchMessages(
  userId: string,
  tenantId: string,
  query: string,
  count: number = 20,
) {
  // Use search.messages API
}
```

#### 5. **Add Channel Management**
```typescript
async createChannel(name: string, isPrivate: boolean) { }
async archiveChannel(channel: string) { }
async inviteToChannel(channel: string, users: string[]) { }
```

#### 6. **Add Error Handling for Rate Limits**
```typescript
// Slack has rate limits - need retry logic
async sendMessageWithRetry(data: SendMessageDto, retries = 3) {
  try {
    return await this.sendMessage(data);
  } catch (error) {
    if (error.response?.data?.error === 'rate_limited') {
      const retryAfter = error.response.headers['retry-after'];
      await sleep(retryAfter * 1000);
      if (retries > 0) {
        return this.sendMessageWithRetry(data, retries - 1);
      }
    }
    throw error;
  }
}
```

#### 7. **Add Webhook Retry Mechanism**
```typescript
// If webhook processing fails, Slack will retry
// Need to handle idempotency using event_id
async processWebhook(payload) {
  const isDuplicate = await this.checkDuplicateEvent(payload.event_id);
  if (isDuplicate) {
    return { success: true, message: 'Already processed' };
  }
  // Process normally
}
```

#### 8. **Add Token Refresh Logic**
```typescript
// Bot tokens don't expire, but user tokens might
// Add token refresh for user tokens if needed
async refreshUserToken(userId: string, tenantId: string) {
  // Implement token refresh
}
```

---
