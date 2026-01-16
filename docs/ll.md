
## How User Credentials Are Saved in Integration Service



### Overview
User credentials (OAuth access tokens) are stored **encrypted** in MongoDB using AES-256-GCM encryption.



### Storage Flow



```
User OAuth Flow → GitHub Access Token → Encrypt with AES-256-GCM → Store in MongoDB
```



### 1. **OAuth Callback** ([`service.ts:125-129`](../integration-service/src/modules/integration/providers/github/oauth/service.ts:125))
When GitHub returns the access token, it's immediately encrypted:



```typescript
// Encrypt the access token
const encryptedToken = await this.securityService.encryptForTenant(
  access_token,
  tenantId,
);
```



### 2. **Encryption Process** ([`security.service.ts:230-239`](../integration-service/src/modules/security/security.service.ts:230))
The `SecurityService.encryptForTenant()` method:



```typescript
async encryptForTenant(data: string, tenantId: string): Promise<string> {
  const tenantKey = await this.getTenantEncryptionKey(tenantId);
  const { encrypted, iv } = await this.encryptData(data);
  
  return JSON.stringify({
    tenantId,
    encrypted,      // AES-256-GCM encrypted data + auth tag
    iv,             // Initialization vector (random 16 bytes)
    timestamp: new Date().toISOString(),
  });
}
```



### 3. **AES-256-GCM Encryption** ([`security.service.ts:104-118`](../integration-service/src/modules/security/security.service.ts:104))
```typescript
async encryptData(data: string): Promise<{ encrypted: string; iv: string }> {
  const algorithm = 'aes-256-gcm';
  const iv = crypto.randomBytes(16);  // Random IV for each encryption
  const cipher = crypto.createCipheriv(algorithm, Buffer.from(this.encryptionKey), iv);
  
  let encrypted = cipher.update(data, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  const authTag = cipher.getAuthTag();  // Authentication tag for integrity
  
  return {
    encrypted: encrypted + ':' + authTag.toString('hex'),
    iv: iv.toString('hex'),
  };
}
```



### 4. **MongoDB Storage** ([`integration.schema.ts`](../integration-service/src/modules/integration/schemas/integration.schema.ts:1))
The encrypted token is stored in the `Integration` collection:



```json
{
  "id": "uuid",
  "tenantId": "test-tenant",
  "name": "GitHub - Folexy13",
  "type": "github",
  "config": {
    "apiUrl": "https://api.github.com",
    "webhookUrl": "http://localhost:7000/webhooks/github/test-tenant",
    "credentials": "{\"tenantId\":\"test-tenant\",\"encrypted\":\"abc123...:authTag\",\"iv\":\"def456...\",\"timestamp\":\"2026-01-14T12:46:58.841Z\"}",
    "options": {
      "scopes": ["repo", "read:user", "read:org"]
    }
  },
  "metadata": {
    "userId": "test-user",
    "githubUserId": 62119915,
    "githubUsername": "Folexy13",
    "connectedAt": "2026-01-14T12:46:58.841Z"
  },
  "active": true
}
```



### 5. **Decryption When Needed** ([`security.service.ts:242-251`](../integration-service/src/modules/security/security.service.ts:242))
When the token is needed (e.g., for API calls):



```typescript
async decryptForTenant(encryptedPayload: string): Promise<{ data: string; tenantId: string }> {
  const payload = JSON.parse(encryptedPayload);
  const data = await this.decryptData(payload.encrypted, payload.iv);
  return { data, tenantId: payload.tenantId };
}
```



### Security Features



| Feature | Implementation |
|---------|----------------|
| **Encryption Algorithm** | AES-256-GCM (authenticated encryption) |
| **Key Size** | 256 bits (32 bytes) |
| **IV** | Random 16 bytes per encryption |
| **Authentication** | GCM auth tag prevents tampering |
| **Tenant Isolation** | Each tenant can have its own encryption key |
| **Key Storage** | `ENCRYPTION_KEY` env var (or AWS Secrets Manager in production) |



### Key Configuration
The encryption key is set via environment variable:
```bash
ENCRYPTION_KEY=test-32-character-encryption-key  # Must be exactly 32 characters
```



In production, tenant-specific keys can be stored in AWS Secrets Manager at `tenant/{tenantId}/encryption-key`.
