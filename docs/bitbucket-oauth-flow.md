# Bitbucket OAuth Connection - How It Works

## Overview

This document explains how users connect their Bitbucket accounts to the integration platform using OAuth 2.0. The flow follows Bitbucket's OAuth 2.0 Authorization Code Grant and includes security measures like state encryption, CSRF protection, token refresh capabilities, and tenant-based credential encryption.

---

## Architecture Components

### Key Services
- **BitbucketOAuthController**: Handles HTTP endpoints for OAuth flow
- **BitbucketOAuthService**: Contains business logic for OAuth operations
- **BitbucketWebhookService**: Processes incoming webhook events
- **SecurityService**: Encrypts/decrypts credentials per tenant
- **IntegrationModel**: MongoDB schema storing integration data

### Security Features
- 🔐 AES-256-CBC encryption for OAuth state tokens
- 🔐 Tenant-specific encryption for access tokens and refresh tokens
- 🔐 Webhook secrets for identifying webhooks
- ⏱️ State expiration (10 minutes)
- 🛡️ CSRF protection via encrypted state parameter
- 🔄 Automatic token refresh when expired

---

## OAuth Flow - Step by Step

### **Step 1: User Initiates Connection**

**Frontend → Backend**
```http
POST /integrations/bitbucket/connect/init
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "scopes": ["repository", "repository:write", "webhook", "account"],
    "redirectUrl": "https://your-app.com/integrations/callback"
  }
```

**What Happens:**
1. Service creates an encrypted state token containing:
   - `userId`: Identifies the user
   - `tenantId`: Identifies the tenant/organization
   - `timestamp`: For expiration validation
   - `redirectUrl`: Where to redirect after OAuth completes

2. Service constructs Bitbucket authorization URL:
   ```
   https://bitbucket.org/site/oauth2/authorize?
     client_id=YOUR_CLIENT_ID&
     response_type=code&
     state=ENCRYPTED_STATE_TOKEN&
     scope=repository repository:write webhook account
   ```

**Backend Response:**
```json
{
  "authUrl": "https://bitbucket.org/site/oauth2/authorize?...",
  "state": "a1b2c3d4:encrypteddata",
  "message": "Redirect user to authUrl to complete Bitbucket authorization"
}
```

**Frontend Action:**
- Redirects user's browser to the `authUrl`

---

### **Step 2: User Authorizes on Bitbucket**

**Bitbucket's Authorization Page**
- User sees requested permissions (scopes)
- User clicks "Grant access" or "Deny"
- If authorized, Bitbucket redirects back to callback URL

---

### **Step 3: Bitbucket Redirects to Callback**

**Bitbucket → Backend**
```http
GET /integrations/bitbucket/callback?code=AUTHORIZATION_CODE&state=ENCRYPTED_STATE
```

**What Happens:**

1. **Validate State Token**
   - Decrypt the state parameter
   - Verify timestamp (must be < 10 minutes old)
   - Extract `userId`, `tenantId`, `redirectUrl`

2. **Exchange Code for Access Token**
   ```http
   POST https://bitbucket.org/site/oauth2/access_token
   Authorization: Basic base64(client_id:client_secret)
   Content-Type: application/x-www-form-urlencoded
   Body:
     grant_type=authorization_code&code=AUTHORIZATION_CODE
   ```

   **Bitbucket Response:**
   ```json
   {
     "access_token": "ACCESS_TOKEN",
     "refresh_token": "REFRESH_TOKEN",
     "expires_in": 7200,
     "scopes": "repository repository:write webhook account",
     "token_type": "bearer"
   }
   ```

3. **Fetch Bitbucket User Info**
   ```http
   GET https://api.bitbucket.org/2.0/user
   Authorization: Bearer ACCESS_TOKEN
   ```

   **Bitbucket Response:**
   ```json
   {
     "uuid": "{1234abcd-5678-efgh-9012-ijklmnop3456}",
     "username": "myusername",
     "display_name": "My Name",
     "links": {
       "avatar": {
         "href": "https://secure.gravatar.com/avatar/..."
       }
     }
   }
   ```

4. **Fetch User Email (Separate Endpoint)**
   ```http
   GET https://api.bitbucket.org/2.0/user/emails
   Authorization: Bearer ACCESS_TOKEN
   ```

   **Bitbucket Response:**
   ```json
   {
     "values": [
       {
         "email": "user@example.com",
         "is_primary": true,
         "is_confirmed": true
       }
     ]
   }
   ```

5. **Encrypt Tokens**
   - Encrypt access token using tenant-specific encryption
   - Encrypt refresh token for future token renewal
   - Store encrypted tokens in database

6. **Generate Webhook Secret**
   - Create random 64-character hex string
   - This helps identify webhooks from this integration

7. **Store Integration in Database**
   ```javascript
   {
     id: "uuid-v4",
     tenantId: "tenant-123",
     name: "Bitbucket - myusername",
     type: "bitbucket",
     config: {
       apiUrl: "https://api.bitbucket.org/2.0",
       webhookUrl: "http://localhost:7000/webhooks/bitbucket/tenant-123",
       credentials: "ENCRYPTED_ACCESS_TOKEN",
       options: {
         webhookSecret: "ENCRYPTED_WEBHOOK_SECRET",
         refreshToken: "ENCRYPTED_REFRESH_TOKEN",
         scopes: ["repository", "repository:write", "webhook", "account"],
         expiresIn: 7200,
         tokenExpiresAt: "2025-11-04T14:00:00.000Z"
       }
     },
     enabledEvents: [
       "repo:push",
       "pullrequest:created",
       "pullrequest:updated",
       "pullrequest:fulfilled",
       "issue:created",
       "issue:updated"
     ],
     active: true,
     metadata: {
       userId: "user-456",
       bitbucketUserId: "{1234abcd-5678-efgh-9012-ijklmnop3456}",
       bitbucketUsername: "myusername",
       bitbucketEmail: "user@example.com",
       bitbucketDisplayName: "My Name",
       bitbucketAvatarUrl: "https://secure.gravatar.com/avatar/...",
       connectedAt: "2025-11-04T12:00:00.000Z",
       tokenType: "bearer",
       webhookSecret: "UNENCRYPTED_SECRET_FOR_VERIFICATION"
     },
     lastSyncAt: "2025-11-04T12:00:00.000Z"
   }
   ```

8. **Redirect User Back to Frontend**
   ```
   https://your-app.com/integrations/callback?
     bitbucket=success&
     username=myusername&
     integration_id=uuid-v4
   ```

---

## Key Differences from GitHub

### **1. Token Expiration**
- **GitHub**: Personal access tokens don't expire
- **Bitbucket**: Access tokens expire (typically 2 hours)
- **Solution**: Store `refresh_token` and automatically refresh when expired

### **2. API Structure**
- **GitHub**: RESTful with `owner/repo` format
- **Bitbucket**: RESTful with `workspace/repo-slug` format
- **Bitbucket**: Uses UUIDs extensively for resource identification

### **3. Webhook Secrets**
- **GitHub**: Native support for webhook secrets with HMAC-SHA256 signing
- **Bitbucket**: No native secret signing support
- **Solution**: Use custom verification methods (IP whitelisting, custom headers)

### **4. Scopes**
- **GitHub**: `repo`, `read:user`, `admin:repo_hook`
- **Bitbucket**: `repository`, `repository:write`, `webhook`, `account`

### **5. User Identification**
- **GitHub**: Uses numeric user IDs
- **Bitbucket**: Uses UUIDs in format `{uuid}`

---

## Automatic Token Refresh

When access token expires, the system automatically refreshes it:

```typescript
// Check if token is expired
if (tokenExpiresAt <= new Date()) {
  // Exchange refresh token for new access token
  POST https://bitbucket.org/site/oauth2/access_token
  Body: grant_type=refresh_token&refresh_token=REFRESH_TOKEN
  
  // Update stored tokens with new ones
  // User doesn't need to re-authenticate
}
```

**Benefits:**
- Seamless user experience
- No manual re-authentication needed
- Tokens are automatically kept fresh

---

## After Connection - What's Enabled

### **1. Check Connection Status**
```http
GET /integrations/bitbucket/status
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
{
  "connected": true,
  "integrationId": "uuid-v4",
  "username": "myusername",
  "email": "user@example.com",
  "displayName": "My Name",
  "avatarUrl": "https://secure.gravatar.com/avatar/...",
  "scopes": ["repository", "repository:write", "webhook", "account"],
  "connectedAt": "2025-11-04T12:00:00.000Z",
  "webhookUrl": "http://localhost:7000/webhooks/bitbucket/tenant-123",
  "tokenExpiresAt": "2025-11-04T14:00:00.000Z"
}
```

### **2. List User's Workspaces**
```http
GET /integrations/bitbucket/workspaces
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
[
  {
    "uuid": "{workspace-uuid}",
    "slug": "my-workspace",
    "name": "My Workspace",
    "is_private": false,
    "links": { ... }
  }
]
```

### **3. List User's Repositories**
```http
GET /integrations/bitbucket/repositories?page=1&pagelen=30
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
{
  "repositories": [
    {
      "uuid": "{repo-uuid}",
      "name": "my-repo",
      "slug": "my-repo",
      "full_name": "my-workspace/my-repo",
      "is_private": false,
      "html_url": "https://bitbucket.org/my-workspace/my-repo",
      "description": "My awesome repository",
      "workspace": {
        "slug": "my-workspace",
        "name": "My Workspace"
      },
      "owner": {
        "username": "myusername",
        "display_name": "My Name",
        "uuid": "{user-uuid}"
      },
      "created_on": "2025-01-01T00:00:00.000Z",
      "updated_on": "2025-11-04T10:00:00.000Z"
    }
  ],
  "page": 1,
  "pagelen": 30,
  "size": 1,
  "next": null
}
```

### **4. Setup Webhook for Repository**
```http
POST /integrations/bitbucket/webhook/setup
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "workspace": "my-workspace",
    "repoSlug": "my-repo",
    "events": ["repo:push", "pullrequest:created", "pullrequest:updated", "issue:created"]
  }

Response:
{
  "success": true,
  "webhookUuid": "{webhook-uuid}",
  "webhookUrl": "http://localhost:7000/webhooks/bitbucket/tenant-123",
  "events": ["repo:push", "pullrequest:created", "pullrequest:updated", "issue:created"],
  "repository": "my-workspace/my-repo",
  "note": "Bitbucket webhooks do not support secret signing. Implement IP whitelisting or custom verification."
}
```

### **5. Disconnect Integration**
```http
POST /integrations/bitbucket/disconnect
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
{
  "success": true,
  "message": "Bitbucket integration disconnected successfully",
  "note": "Tokens expire automatically. User can manually revoke access at https://bitbucket.org/account/settings/app-authorizations/"
}
```

---

## Webhook Event Processing

### **Supported Events**

| Event Type | Description |
|------------|-------------|
| `repo:push` | Code pushed to repository |
| `pullrequest:created` | New pull request created |
| `pullrequest:updated` | Pull request updated |
| `pullrequest:fulfilled` | Pull request merged |
| `pullrequest:approved` | Pull request approved |
| `issue:created` | New issue created |
| `issue:updated` | Issue updated |
| `issue:comment_created` | Comment added to issue |

### **Webhook Payload Transformation**

The service transforms Bitbucket's webhook payloads into a standardized format:

**Push Event Example:**
```json
{
  "eventType": "repo:push",
  "timestamp": "2025-11-04T12:00:00.000Z",
  "integration": {
    "id": "uuid-v4",
    "name": "Bitbucket - myusername"
  },
  "repository": {
    "uuid": "{repo-uuid}",
    "name": "my-repo",
    "fullName": "my-workspace/my-repo",
    "workspace": "my-workspace"
  },
  "push": {
    "changes": [
      {
        "new": {
          "type": "branch",
          "name": "main",
          "target": {
            "hash": "abc123def456",
            "message": "Update README.md",
            "author": {
              "user": "myusername"
            },
            "date": "2025-11-04T11:59:00.000Z"
          }
        },
        "commits": [
          {
            "hash": "abc123def456",
            "message": "Update README.md",
            "author": {
              "user": "myusername"
            },
            "date": "2025-11-04T11:59:00.000Z"
          }
        ]
      }
    ]
  },
  "actor": {
    "username": "myusername",
    "displayName": "My Name",
    "uuid": "{user-uuid}"
  }
}
```

---

## Security Implementation Details

### **1. State Encryption (CSRF Protection)**

Same as GitHub - uses AES-256-CBC encryption:

```typescript
// Encrypt
const iv = crypto.randomBytes(16);
const cipher = crypto.createCipheriv('aes-256-cbc', encryptionKey, iv);
const encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex') + cipher.final('hex');
const state = `${iv.toString('hex')}:${encrypted}`;
```

### **2. Tenant-Specific Token Encryption**
- Both access tokens AND refresh tokens are encrypted
- Each tenant has isolated encryption
- Tokens are decrypted only when making API calls

### **3. Webhook Verification**

⚠️ **Important**: Bitbucket doesn't support HMAC signatures like GitHub

**Available Verification Methods:**

1. **User-Agent Verification** (Basic)
   ```typescript
   const userAgent = headers['user-agent'];
   if (!userAgent.includes('Bitbucket')) {
     return false;
   }
   ```

2. **IP Whitelisting** (Recommended)
   - Verify requests come from Bitbucket's IP ranges
   - Update IP list as Bitbucket publishes changes

3. **Custom Token in URL** (Alternative)
   ```
   https://your-domain.com/webhooks/bitbucket/{tenantId}?token={secret}
   ```

4. **UUID Verification**
   - Check `x-hook-uuid` header matches stored webhook UUIDs

### **4. Token Refresh Flow**

```typescript
// Automatic refresh when token expired
if (tokenExpiresAt <= new Date()) {
  // Exchange refresh token
  const response = await axios.post(
    'https://bitbucket.org/site/oauth2/access_token',
    'grant_type=refresh_token&refresh_token=' + refreshToken,
    { auth: { username: clientId, password: clientSecret } }
  );
  
  // Store new tokens
  await updateStoredTokens(response.data.access_token, response.data.refresh_token);
}
```

---

## Configuration Requirements

### **Environment Variables**
```env
# Bitbucket OAuth App Credentials (from Bitbucket OAuth consumers)
BITBUCKET_OAUTH_CLIENT_ID=your_client_id
BITBUCKET_OAUTH_CLIENT_SECRET=your_client_secret

# OAuth Callback URL (must match Bitbucket App settings)
BITBUCKET_OAUTH_CALLBACK_URL=http://localhost:7000/integrations/bitbucket/callback

# Public URL for webhooks (Bitbucket must be able to reach this)
PUBLIC_URL=https://your-domain.com

# Frontend URL for redirects after OAuth
FRONTEND_URL=https://your-app.com

# Encryption key (32 bytes for AES-256)
ENCRYPTION_KEY=your-32-byte-encryption-key-here
```

### **Bitbucket OAuth Consumer Setup**
1. Go to Bitbucket → Settings → OAuth → Add consumer
2. Configure:
   - **Name**: Your App Name
   - **Callback URL**: http://localhost:7000/integrations/bitbucket/callback
   - **Permissions**: 
     - Account: Read
     - Repositories: Read, Write
     - Webhooks: Read and write
3. Get `Key` (Client ID) and `Secret` (Client Secret)

---

## Error Handling

### **Common Errors**

| Error | Cause | Solution |
|-------|-------|----------|
| `OAuth state expired` | State token > 10 minutes old | User needs to restart OAuth flow |
| `Invalid or corrupted OAuth state` | Tampered state parameter | Security feature - restart flow |
| `Bitbucket OAuth is not configured` | Missing `BITBUCKET_OAUTH_CLIENT_ID` | Set environment variables |
| `Failed to obtain access token` | Invalid code or expired | Bitbucket rejected exchange - restart |
| `Failed to refresh access token` | Refresh token invalid/expired | User needs to reconnect |
| `Bitbucket integration not found` | User never connected or disconnected | User needs to connect first |

### **Token Expiration Handling**
- Access tokens expire in ~2 hours
- System automatically refreshes using refresh token
- If refresh fails, user must reconnect

---

## API Differences: GitHub vs Bitbucket

| Feature | GitHub | Bitbucket |
|---------|--------|-----------|
| **Base API URL** | `https://api.github.com` | `https://api.bitbucket.org/2.0` |
| **Repository Path** | `owner/repo` | `workspace/repo-slug` |
| **User ID** | Numeric (e.g., 12345) | UUID (e.g., `{uuid}`) |
| **Token Expiry** | Never (unless revoked) | ~2 hours |
| **Refresh Token** | Not provided | Provided and required |
| **Webhook Signing** | HMAC-SHA256 | Not supported |
| **Pagination** | `page` & `per_page` | `page` & `pagelen` |
| **User Info** | Single endpoint | Multiple endpoints (user, emails) |

---

## Data Flow Diagram

```
┌─────────┐                  ┌─────────┐                  ┌──────────┐
│ Frontend│                  │ Backend │                  │Bitbucket │
└────┬────┘                  └────┬────┘                  └────┬─────┘
     │                            │                            │
     │ 1. POST /connect/init      │                            │
     ├───────────────────────────>│                            │
     │                            │                            │
     │ 2. Return authUrl          │                            │
     │<───────────────────────────┤                            │
     │                            │                            │
     │ 3. Redirect to Bitbucket   │                            │
     ├────────────────────────────┼───────────────────────────>│
     │                            │                            │
     │                            │ 4. User authorizes         │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 5. Bitbucket redirects     │
     │                            │    with code & state       │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 6. Exchange for tokens     │
     │                            ├───────────────────────────>│
     │                            │                            │
     │                            │ 7. Access + Refresh tokens │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 8. Get user info           │
     │                            ├───────────────────────────>│
     │                            │                            │
     │                            │ 9. User data               │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 10. Get emails             │
     │                            ├───────────────────────────>│
     │                            │                            │
     │                            │ 11. Email data             │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 12. Store encrypted tokens │
     │                            │     in database            │
     │                            │                            │
     │ 13. Redirect to frontend   │                            │
     │     with success           │                            │
     │<───────────────────────────┤                            │
     │                            │                            │
     
     [Later: Token Refresh Flow]
     
     │                            │ 14. Token expired, refresh │
     │                            ├───────────────────────────>│
     │                            │                            │
     │                            │ 15. New tokens             │
     │                            │<───────────────────────────┤
     │                            │                            │
```

---

## Next Steps After Connection

Once connected, the system can:

1. **Fetch workspaces** - List all workspaces user has access to
2. **Fetch repositories** - List all repos across workspaces
3. **Setup webhooks** - Automatically configure webhooks on selected repos
4. **Receive events** - Process push, PR, issues events via webhooks
5. **Make API calls** - Use stored access token for Bitbucket API operations
6. **Auto-refresh tokens** - Seamlessly refresh expired tokens
7. **Sync data** - Periodically sync repo data, commits, PRs, etc.

---

## Maintenance & Monitoring

### **Token Management**
- Monitor token expiration times
- Log refresh operations
- Alert if refresh token becomes invalid
- Track refresh token usage patterns

### **Rate Limits**
- Bitbucket Cloud: 1,000 requests/hour per user
- Check `X-RateLimit-Remaining` header
- Implement exponential backoff on 429 responses

### **Webhook Health**
- Bitbucket retries failed webhooks (with exponential backoff)
- Monitor webhook delivery in Bitbucket UI
- Implement custom retry logic for critical events
- Check for User-Agent verification failures

### **Token Refresh Failures**
- Alert when refresh tokens fail
- Provide user notification for re-authentication
- Log refresh failure patterns for debugging

---

## Summary

The Bitbucket OAuth flow provides secure, user-authorized access to Bitbucket resources with automatic token management:

✅ **Secure**: Encrypted tokens, CSRF protection, webhook verification  
✅ **Tenant-Isolated**: Each tenant's data is encrypted separately  
✅ **Stateless**: No session storage, everything in encrypted state  
✅ **Auto-Refresh**: Tokens automatically refreshed when expired  
✅ **Scalable**: Supports multiple users per tenant  
✅ **Auditable**: All connections logged with timestamps  
✅ **Workspace Support**: Full support for Bitbucket workspaces

Users can connect once and the system handles all subsequent Bitbucket API interactions automatically, including token refresh.
