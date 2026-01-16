# GitHub OAuth Connection - How It Works

## Overview

This document explains how users connect their GitHub accounts to the integration platform using OAuth 2.0. The flow follows GitHub's OAuth Web Application Flow and includes security measures like state encryption, CSRF protection, and tenant-based credential encryption.

---

## Architecture Components

### Key Services
- **GitHubOAuthController**: Handles HTTP endpoints for OAuth flow
- **GitHubOAuthService**: Contains business logic for OAuth operations
- **SecurityService**: Encrypts/decrypts credentials per tenant
- **IntegrationModel**: MongoDB schema storing integration data

### Security Features
- 🔐 AES-256-CBC encryption for OAuth state tokens
- 🔐 Tenant-specific encryption for access tokens
- 🔐 Webhook secrets for verifying GitHub events
- ⏱️ State expiration (10 minutes)
- 🛡️ CSRF protection via encrypted state parameter

---

## OAuth Flow - Step by Step

### **Step 1: User Initiates Connection**

**Frontend → Backend**
```http
POST /integrations/github/connect/init
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "scopes": ["repo", "read:user", "read:org", "admin:repo_hook"],
    "redirectUrl": "https://your-app.com/integrations/callback"
  }
```

**What Happens:**
1. Service creates an encrypted state token containing:
   - `userId`: Identifies the user
   - `tenantId`: Identifies the tenant/organization
   - `timestamp`: For expiration validation
   - `redirectUrl`: Where to redirect after OAuth completes

2. Service constructs GitHub authorization URL:
   ```
   https://github.com/login/oauth/authorize?
     client_id=YOUR_CLIENT_ID&
     redirect_uri=http://localhost:7000/integrations/github/callback&
     scope=repo read:user read:org admin:repo_hook&
     state=ENCRYPTED_STATE_TOKEN&
     allow_signup=true
   ```

**Backend Response:**
```json
{
  "authUrl": "https://github.com/login/oauth/authorize?...",
  "state": "a1b2c3d4:encrypteddata",
  "message": "Redirect user to authUrl to complete GitHub authorization"
}
```

**Frontend Action:**
- Redirects user's browser to the `authUrl`

---

### **Step 2: User Authorizes on GitHub**

**GitHub's Authorization Page**
- User sees requested permissions (scopes)
- User clicks "Authorize" or "Deny"
- If authorized, GitHub redirects back to callback URL

---

### **Step 3: GitHub Redirects to Callback**

**GitHub → Backend**
```http
GET /integrations/github/callback?code=AUTHORIZATION_CODE&state=ENCRYPTED_STATE
```

**What Happens:**

1. **Validate State Token**
   - Decrypt the state parameter
   - Verify timestamp (must be < 10 minutes old)
   - Extract `userId`, `tenantId`, `redirectUrl`

2. **Exchange Code for Access Token**
   ```http
   POST https://github.com/login/oauth/access_token
   Body:
     {
       "client_id": "YOUR_CLIENT_ID",
       "client_secret": "YOUR_CLIENT_SECRET",
       "code": "AUTHORIZATION_CODE",
       "redirect_uri": "http://localhost:7000/integrations/github/callback"
     }
   ```

   **GitHub Response:**
   ```json
   {
     "access_token": "gho_1234567890...",
     "token_type": "bearer",
     "scope": "repo,read:user,read:org,admin:repo_hook"
   }
   ```

3. **Fetch GitHub User Info**
   ```http
   GET https://api.github.com/user
   Authorization: Bearer gho_1234567890...
   ```

   **GitHub Response:**
   ```json
   {
     "id": 12345,
     "login": "octocat",
     "name": "The Octocat",
     "email": "octocat@github.com",
     "avatar_url": "https://avatars.githubusercontent.com/u/12345"
   }
   ```

4. **Encrypt Access Token**
   - Use tenant-specific encryption key
   - Store encrypted token in database

5. **Generate Webhook Secret**
   - Create random 64-character hex string
   - This will be used to verify incoming webhooks from GitHub

6. **Store Integration in Database**
   ```javascript
   {
     id: "uuid-v4",
     tenantId: "tenant-123",
     name: "GitHub - octocat",
     type: "github",
     config: {
       apiUrl: "https://api.github.com",
       webhookUrl: "http://localhost:7000/webhooks/github/tenant-123",
       credentials: "ENCRYPTED_ACCESS_TOKEN",
       options: {
         webhookSecret: "ENCRYPTED_WEBHOOK_SECRET",
         scopes: ["repo", "read:user", "read:org", "admin:repo_hook"]
       }
     },
     enabledEvents: ["push", "pull_request", "issues", "issue_comment", "pull_request_review"],
     active: true,
     metadata: {
       userId: "user-456",
       githubUserId: 12345,
       githubUsername: "octocat",
       githubEmail: "octocat@github.com",
       githubName: "The Octocat",
       githubAvatarUrl: "https://avatars.githubusercontent.com/u/12345",
       connectedAt: "2025-11-04T12:00:00.000Z",
       tokenType: "bearer",
       webhookSecret: "UNENCRYPTED_SECRET_FOR_VERIFICATION"
     },
     lastSyncAt: "2025-11-04T12:00:00.000Z"
   }
   ```

7. **Redirect User Back to Frontend**
   ```
   https://your-app.com/integrations/callback?
     github=success&
     username=octocat&
     integration_id=uuid-v4
   ```

---

## After Connection - What's Enabled

### **1. Check Connection Status**
```http
GET /integrations/github/status
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
{
  "connected": true,
  "integrationId": "uuid-v4",
  "username": "octocat",
  "email": "octocat@github.com",
  "avatarUrl": "https://avatars.githubusercontent.com/u/12345",
  "scopes": ["repo", "read:user", "read:org", "admin:repo_hook"],
  "connectedAt": "2025-11-04T12:00:00.000Z",
  "webhookUrl": "http://localhost:7000/webhooks/github/tenant-123"
}
```

### **2. List User's Repositories**
```http
GET /integrations/github/repositories?page=1&per_page=30
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
[
  {
    "id": 123456,
    "name": "my-repo",
    "full_name": "octocat/my-repo",
    "private": false,
    "html_url": "https://github.com/octocat/my-repo",
    "description": "My awesome repository",
    "owner": {
      "login": "octocat",
      "avatar_url": "https://avatars.githubusercontent.com/u/12345"
    },
    "permissions": {
      "admin": true,
      "push": true,
      "pull": true
    }
  }
]
```

### **3. Setup Webhook for Repository**
```http
POST /integrations/github/webhook/setup
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "owner": "octocat",
    "repo": "my-repo",
    "events": ["push", "pull_request", "issues"]
  }

Response:
{
  "success": true,
  "webhookId": 987654,
  "webhookUrl": "http://localhost:7000/webhooks/github/tenant-123",
  "events": ["push", "pull_request", "issues"],
  "repository": "octocat/my-repo"
}
```

**What This Does:**
- Creates a webhook in the GitHub repository
- Configures it to send events to your webhook endpoint
- Uses the stored webhook secret for signature verification

### **4. Disconnect Integration**
```http
POST /integrations/github/disconnect
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456

Response:
{
  "success": true,
  "message": "GitHub integration disconnected successfully"
}
```

**What This Does:**
- Revokes the access token on GitHub (best effort)
- Marks integration as inactive in database
- User must reconnect to re-enable

---

## Security Implementation Details

### **1. State Encryption (CSRF Protection)**

```typescript
// Encrypt
const iv = crypto.randomBytes(16);
const cipher = crypto.createCipheriv('aes-256-cbc', encryptionKey, iv);
const encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex') + cipher.final('hex');
const state = `${iv.toString('hex')}:${encrypted}`;

// Decrypt
const [ivHex, encrypted] = state.split(':');
const decipher = crypto.createDecipheriv('aes-256-cbc', encryptionKey, Buffer.from(ivHex, 'hex'));
const decrypted = decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
const data = JSON.parse(decrypted);
```

### **2. Tenant-Specific Token Encryption**
- Access tokens are encrypted using `SecurityService.encryptForTenant()`
- Each tenant has isolated encryption
- Tokens are decrypted only when making API calls on behalf of the user

### **3. Webhook Secret Verification**
- GitHub signs webhook payloads with HMAC-SHA256
- Your webhook handler verifies using stored secret:
  ```typescript
  const signature = crypto
    .createHmac('sha256', webhookSecret)
    .update(JSON.stringify(payload))
    .digest('hex');
  
  const expectedSignature = `sha256=${signature}`;
  const receivedSignature = request.headers['x-hub-signature-256'];
  
  if (expectedSignature !== receivedSignature) {
    throw new UnauthorizedException('Invalid webhook signature');
  }
  ```

---

## Configuration Requirements

### **Environment Variables**
```env
# GitHub OAuth App Credentials (from GitHub Developer Settings)
GITHUB_OAUTH_CLIENT_ID=Iv1.1234567890abcdef
GITHUB_OAUTH_CLIENT_SECRET=1234567890abcdef1234567890abcdef12345678

# OAuth Callback URL (must match GitHub App settings)
GITHUB_OAUTH_CALLBACK_URL=http://localhost:7000/integrations/github/callback

# Public URL for webhooks (GitHub must be able to reach this)
PUBLIC_URL=https://your-domain.com

# Frontend URL for redirects after OAuth
FRONTEND_URL=https://your-app.com

# Encryption key (32 bytes for AES-256)
ENCRYPTION_KEY=your-32-byte-encryption-key-here
```

### **GitHub OAuth App Setup**
1. Go to GitHub → Settings → Developer settings → OAuth Apps → New OAuth App
2. Configure:
   - **Application name**: Your App Name
   - **Homepage URL**: https://your-app.com
   - **Authorization callback URL**: http://localhost:7000/integrations/github/callback
3. Get `Client ID` and `Client Secret`

---

## Error Handling

### **Common Errors**

| Error | Cause | Solution |
|-------|-------|----------|
| `OAuth state expired` | State token > 10 minutes old | User needs to restart OAuth flow |
| `Invalid or corrupted OAuth state` | Tampered state parameter | Security feature - restart flow |
| `GitHub OAuth is not configured` | Missing `GITHUB_OAUTH_CLIENT_ID` | Set environment variables |
| `Failed to obtain access token` | Invalid code or expired | GitHub rejected the exchange - restart |
| `GitHub integration not found` | User never connected or disconnected | User needs to connect first |

---

## Data Flow Diagram

```
┌─────────┐                  ┌─────────┐                  ┌─────────┐
│ Frontend│                  │ Backend │                  │ GitHub  │
└────┬────┘                  └────┬────┘                  └────┬────┘
     │                            │                            │
     │ 1. POST /connect/init      │                            │
     ├───────────────────────────>│                            │
     │                            │                            │
     │ 2. Return authUrl          │                            │
     │<───────────────────────────┤                            │
     │                            │                            │
     │ 3. Redirect to GitHub      │                            │
     ├────────────────────────────┼───────────────────────────>│
     │                            │                            │
     │                            │ 4. User authorizes         │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 5. GitHub redirects with   │
     │                            │    code & state            │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 6. Exchange code for token │
     │                            ├───────────────────────────>│
     │                            │                            │
     │                            │ 7. Access token            │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 8. Get user info           │
     │                            ├───────────────────────────>│
     │                            │                            │
     │                            │ 9. User data               │
     │                            │<───────────────────────────┤
     │                            │                            │
     │                            │ 10. Store encrypted token  │
     │                            │     in database            │
     │                            │                            │
     │ 11. Redirect to frontend   │                            │
     │    with success            │                            │
     │<───────────────────────────┤                            │
     │                            │                            │
```

---

## Next Steps After Connection

Once connected, the system can:

1. **Fetch repositories** - List all repos user has access to
2. **Setup webhooks** - Automatically configure webhooks on selected repos
3. **Receive events** - Process push, PR, issues events via webhooks
4. **Make API calls** - Use stored access token for GitHub API operations
5. **Sync data** - Periodically sync repo data, commits, PRs, etc.

---

## Maintenance & Monitoring

### **Token Expiration**
- GitHub personal access tokens don't expire unless revoked
- OAuth tokens can be refreshed (not implemented yet)
- Monitor for 401 responses from GitHub API

### **Rate Limits**
- Authenticated: 5,000 requests/hour per user
- Check `X-RateLimit-Remaining` header
- Implement exponential backoff on 429 responses

### **Webhook Health**
- GitHub retries failed webhooks with exponential backoff
- Monitor webhook delivery status in GitHub UI
- Check for signature verification failures

---

## Summary

The GitHub OAuth flow provides secure, user-authorized access to GitHub resources:

✅ **Secure**: Encrypted tokens, CSRF protection, webhook signing  
✅ **Tenant-Isolated**: Each tenant's data is encrypted separately  
✅ **Stateless**: No session storage, everything in encrypted state  
✅ **Scalable**: Supports multiple users per tenant  
✅ **Auditable**: All connections logged with timestamps  

Users can connect once and the system handles all subsequent GitHub API interactions automatically.
