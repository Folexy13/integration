# Jira Integration Implementation

## Overview

The Jira integration enables seamless interaction with Jira Cloud instances through OAuth 2.0 authentication, allowing applications to manage issues, track project progress, and receive real-time updates through webhooks.

## Architecture

```mermaid
graph TB
    subgraph Frontend
        UI[User Interface]
    end

    subgraph Integration Service
        OAS[OAuth Service]
        TS[Ticket Service]
        WHS[Webhook Service]
        SEC[Security Service]
        AUD[Audit Service]
        KAF[Kafka Producer]
    end

    subgraph External
        JRA[Jira Cloud]
        ATL[Atlassian Auth]
        S3[S3 Storage]
        KBR[Kafka Broker]
    end

    UI --> OAS
    UI --> TS
    JRA --> WHS
    OAS --> ATL
    TS --> JRA
    WHS --> S3
    WHS --> KAF
    KAF --> KBR
    OAS --> SEC
    TS --> SEC
    WHS --> SEC
    OAS --> AUD
    TS --> AUD
    WHS --> AUD
```

## Authentication Flow

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Backend
    participant Atlassian
    participant Jira

    User->>Frontend: Click Connect Jira
    Frontend->>Backend: /integrations/jira/connect/init
    Backend->>Backend: Generate state token
    Backend->>Frontend: Return auth URL
    Frontend->>Atlassian: Redirect to auth URL
    User->>Atlassian: Login & authorize
    Atlassian->>Backend: OAuth callback with code
    Backend->>Atlassian: Exchange code for tokens
    Backend->>Jira: Get available sites
    Backend->>Jira: Get user info
    Backend->>Backend: Store encrypted tokens
    Backend->>Frontend: Return success & site info
    Frontend->>User: Show connected status
```

## Issue Creation Flow

```mermaid
sequenceDiagram
    participant UI
    participant Service
    participant Jira
    participant Audit

    UI->>Service: Create Issue Request
    Service->>Service: Validate Request
    Service->>Jira: Create Issue API Call
    Jira-->>Service: Issue Created
    Service->>Audit: Log Operation
    Service->>UI: Return Issue Details
```

## Webhook Processing Flow

```mermaid
sequenceDiagram
    participant Jira
    participant Webhook
    participant S3
    participant Kafka
    participant Audit

    Jira->>Webhook: Event Notification
    Webhook->>Webhook: Validate Event
    Webhook->>S3: Store Raw Payload
    Webhook->>Webhook: Transform Event
    Webhook->>Kafka: Publish Event
    Webhook->>Audit: Log Event
    Webhook->>Jira: Return 200 OK
```

## Key Components

### OAuth Service (JiraOAuthService)
- Manages OAuth 2.0 authentication flow
- Handles token refresh and encryption
- Validates state tokens for security
- Stores integration configuration

### Ticket Service (JiraTicketService)
- Provides CRUD operations for issues
- Manages issue transitions and comments
- Implements JQL search capabilities
- Handles project and metadata operations

### Webhook Service (JiraWebhookService)
- Processes incoming webhook events
- Validates webhook authenticity
- Transforms events to standard format
- Publishes events to Kafka

## Data Models

### Integration Model
```typescript
interface Integration {
    id: string;
    tenantId: string;
    name: string;
    type: 'jira';
    config: {
        apiUrl: string;
        webhookUrl: string;
        credentials: {
            token: string;
        };
        options: {
            webhookSecret: string;
            refreshToken: string;
            scopes: string[];
            expiresIn: number;
            tokenExpiresAt: Date;
            cloudId: string;
            siteUrl: string;
            siteName: string;
        };
    };
    enabledEvents: string[];
    active: boolean;
    metadata: {
        userId: string;
        cloudId: string;
        siteUrl: string;
        siteName: string;
        jiraAccountId: string;
        jiraDisplayName: string;
        jiraEmail: string;
        jiraAvatarUrl: string;
        jiraTimeZone: string;
        connectedAt: Date;
        webhookSecret: string;
    };
    lastSyncAt: Date;
}
```

### Webhook Ingress Model
```typescript
interface WebhookIngress {
    id: string;
    tenantId: string;
    provider: 'jira';
    payload: {
        s3Key: string;
        size: number;
        contentType: string;
    };
    metadata: {
        integrationId: string;
        eventType: string;
        headers: Record<string, string>;
    };
    receivedAt: Date;
    correlationId: string;
    status: 'processing' | 'processed' | 'failed';
    payloadHash: string;
    retryCount: number;
}
```

## Supported Events

| Event Type | Description |
|------------|-------------|
| jira:issue_created | New issue created |
| jira:issue_updated | Issue fields updated |
| jira:issue_deleted | Issue deleted |
| comment_created | Comment added to issue |
| comment_updated | Comment edited |
| comment_deleted | Comment removed |
| worklog_updated | Time logging updated |
| issue_property_set | Custom property set |
| issue_property_deleted | Custom property removed |

## Security Measures

1. **Token Security**
   - Tokens encrypted at rest using AES-256
   - Per-tenant encryption
   - Automatic token refresh
   - Token expiration monitoring

2. **Webhook Security**
   - HTTPS required
   - User-agent validation
   - Webhook secret verification
   - Rate limiting

3. **Data Isolation**
   - Multi-tenant architecture
   - Per-tenant event filtering
   - Scoped access tokens
   - Audit logging

## Error Handling

1. **API Errors**
   - Rate limit handling
   - Token refresh retry logic
   - Field validation errors
   - Custom error messages

2. **Webhook Processing**
   - Idempotency checks
   - Dead letter queuing
   - Retry mechanisms
   - Error logging

3. **Recovery Mechanisms**
   - Automatic token refresh
   - Request retry with backoff
   - Connection recovery
   - State validation

## Best Practices

1. **Performance**
   - Cache frequent queries
   - Batch operations
   - Selective field fetching
   - Webhook async processing

2. **Reliability**
   - Rate limit respect
   - Token refresh monitoring
   - Error retry logic
   - State validation

3. **Security**
   - Token encryption
   - Webhook validation
   - HTTPS enforcement
   - Audit logging

4. **Maintainability**
   - Modular services
   - Standard event format
   - Comprehensive logging
   - Clear documentation

## Configuration

Required environment variables:
```env
# Jira OAuth
JIRA_OAUTH_CLIENT_ID=your_client_id
JIRA_OAUTH_CLIENT_SECRET=your_client_secret
JIRA_OAUTH_CALLBACK_URL=http://localhost:7000/integrations/jira/callback

# Application URLs
PUBLIC_URL=https://your-domain.com
FRONTEND_URL=https://your-app.com

# Security
ENCRYPTION_KEY=your-32-byte-encryption-key

# Storage
S3_BUCKET=hayrok-integration-payloads

# Messaging
KAFKA_BROKERS=localhost:9092
```

## Integration Steps

1. **Register Jira App**
   - Create OAuth 2.0 app in Atlassian Developer Console
   - Configure callback URL
   - Request required scopes

2. **Configure Environment**
   - Set environment variables
   - Configure encryption key
   - Set up S3 storage
   - Configure Kafka

3. **Implement Authentication**
   - Initialize OAuth flow
   - Handle callbacks
   - Store tokens
   - Set up refresh mechanism

4. **Enable Webhooks**
   - Configure webhook endpoint
   - Set up event filtering
   - Implement processing logic
   - Configure storage

## Troubleshooting

Common issues and solutions:

1. **Authentication Issues**
   - Invalid tokens: Reinitiate OAuth flow
   - Token expired: Check refresh mechanism
   - No sites found: Verify user permissions

2. **Webhook Issues**
   - Events not received: Check endpoint accessibility
   - Invalid events: Verify event types
   - Processing fails: Check logs for errors

3. **API Issues**
   - Rate limiting: Implement backoff
   - Invalid fields: Check schema
   - Permission errors: Verify scopes

## Monitoring

Key metrics to monitor:

1. **Integration Health**
   - Token expiration
   - Webhook processing rate
   - Error rates
   - API response times

2. **Usage Metrics**
   - Active integrations
   - Event volumes
   - API call distribution
   - Storage usage

3. **Error Tracking**
   - Authentication failures
   - Webhook processing errors
   - API errors
   - Rate limit hits