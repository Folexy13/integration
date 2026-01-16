# Jira Integration - Complete Guide

## Overview

This comprehensive guide covers the complete Jira integration including OAuth authentication, ticket management, and webhook event processing. The integration enables your application to interact with Jira Cloud instances, create and manage issues, and receive real-time updates.

## Table of Contents

1. [Architecture](#architecture)
2. [OAuth Setup](#oauth-setup)
3. [Authentication Flow](#authentication-flow)
4. [Ticket Management](#ticket-management)
5. [Webhook Events](#webhook-events)
6. [API Reference](#api-reference)
7. [Use Cases](#use-cases)
8. [Best Practices](#best-practices)

---

## Architecture

### Folder Structure

```
src/modules/integration/workflow/jira/
├── oauth/
│   ├── service.ts          # OAuth 2.0 authentication
│   └── controller.ts       # OAuth REST endpoints
├── ticket/
│   ├── service.ts          # Ticket/issue management
│   └── controller.ts       # Ticket REST endpoints
└── webhook/
    ├── service.ts          # Webhook event processing
    └── controller.ts       # Webhook receiver endpoint
```

### Key Components

- **JiraOAuthService**: Handles OAuth 2.0 authorization code grant flow
- **JiraTicketService**: Manages issue CRUD operations, comments, transitions
- **JiraWebhookService**: Processes incoming webhook events
- **SecurityService**: Encrypts/decrypts OAuth tokens per tenant
- **AuditService**: Logs all Jira operations for compliance

---

## OAuth Setup

### Prerequisites

1. **Create an OAuth 2.0 App in Atlassian Developer Console**
   - Go to https://developer.atlassian.com/console/myapps/
   - Click "Create" → "OAuth 2.0 integration"
   - Configure your app:
     - **App name**: Your Application Name
     - **Callback URL**: `http://localhost:7000/integrations/jira/callback`
     - **Permissions**: Read/Write Jira data, Manage webhooks

2. **Required OAuth Scopes**
   ```
   read:jira-work          # Read issues, projects, users
   write:jira-work         # Create/update issues
   read:jira-user          # Read user information
   manage:jira-webhook     # Create and manage webhooks
   ```

3. **Environment Variables**
   ```env
   # Jira OAuth Credentials
   JIRA_OAUTH_CLIENT_ID=your_client_id
   JIRA_OAUTH_CLIENT_SECRET=your_client_secret
   JIRA_OAUTH_CALLBACK_URL=http://localhost:7000/integrations/jira/callback
   
   # Application URLs
   PUBLIC_URL=https://your-domain.com
   FRONTEND_URL=https://your-app.com
   
   # Encryption (32 bytes for AES-256)
   ENCRYPTION_KEY=your-32-byte-encryption-key
   ```

---

## Authentication Flow

### Step 1: Initialize OAuth

**Request:**
```http
POST /integrations/jira/connect/init
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "scopes": ["read:jira-work", "write:jira-work", "read:jira-user", "manage:jira-webhook"],
    "redirectUrl": "https://your-app.com/integrations/callback"
  }
```

**Response:**
```json
{
  "authUrl": "https://auth.atlassian.com/authorize?audience=api.atlassian.com&client_id=...",
  "state": "encrypted-state-token",
  "message": "Redirect user to authUrl to complete Jira authorization"
}
```

### Step 2: User Authorizes

User is redirected to Atlassian authorization page where they:
1. Log in to their Atlassian account
2. Select which Jira site to connect
3. Review requested permissions
4. Click "Accept"

### Step 3: OAuth Callback

Atlassian redirects back with authorization code:

```http
GET /integrations/jira/callback?code=AUTHORIZATION_CODE&state=ENCRYPTED_STATE
```

Backend automatically:
1. Validates state token
2. Exchanges code for access token
3. Fetches accessible Jira sites
4. Retrieves user information
5. Encrypts and stores tokens
6. Redirects to frontend

**Success Response:**
```json
{
  "success": true,
  "integrationId": "uuid-v4",
  "cloudId": "cloud-id",
  "siteName": "My Jira Site",
  "siteUrl": "https://mysite.atlassian.net",
  "displayName": "John Doe",
  "jiraAccountId": "557058:abc123",
  "webhookUrl": "http://localhost:7000/webhooks/jira/tenant-123",
  "availableResources": [
    {
      "id": "cloud-id",
      "name": "My Jira Site",
      "url": "https://mysite.atlassian.net",
      "scopes": ["read:jira-work", "write:jira-work"]
    }
  ]
}
```

### Step 4: Check Connection Status

```http
GET /integrations/jira/status
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
{
  "connected": true,
  "integrationId": "uuid-v4",
  "cloudId": "cloud-id",
  "siteName": "My Jira Site",
  "siteUrl": "https://mysite.atlassian.net",
  "displayName": "John Doe",
  "email": "john@example.com",
  "avatarUrl": "https://avatar-url.com/48x48.png",
  "scopes": ["read:jira-work", "write:jira-work", "read:jira-user"],
  "connectedAt": "2025-11-04T12:00:00.000Z",
  "tokenExpiresAt": "2025-11-04T13:00:00.000Z"
}
```

---

## Ticket Management

### Get Projects

```http
GET /integrations/jira/tickets/projects
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
[
  {
    "id": "10000",
    "key": "PROJ",
    "name": "My Project",
    "projectTypeKey": "software",
    "simplified": false,
    "style": "classic",
    "isPrivate": false,
    "avatarUrls": {
      "48x48": "https://..."
    }
  }
]
```

### Get Issue Types for Project

```http
GET /integrations/jira/tickets/projects/PROJ/issue-types
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
[
  {
    "id": "10001",
    "name": "Task",
    "description": "A task that needs to be done",
    "iconUrl": "https://...",
    "subtask": false
  },
  {
    "id": "10002",
    "name": "Bug",
    "description": "A problem which impairs or prevents functionality",
    "iconUrl": "https://...",
    "subtask": false
  },
  {
    "id": "10003",
    "name": "Story",
    "description": "A user story",
    "iconUrl": "https://...",
    "subtask": false
  }
]
```

### Get Priorities

```http
GET /integrations/jira/tickets/priorities
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
[
  {
    "id": "1",
    "name": "Highest",
    "iconUrl": "https://..."
  },
  {
    "id": "2",
    "name": "High",
    "iconUrl": "https://..."
  },
  {
    "id": "3",
    "name": "Medium",
    "iconUrl": "https://..."
  },
  {
    "id": "4",
    "name": "Low",
    "iconUrl": "https://..."
  }
]
```

### Create Issue

```http
POST /integrations/jira/tickets
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "projectKey": "PROJ",
    "summary": "Fix login bug",
    "description": "Users cannot login with their email address",
    "issueType": "Bug",
    "priority": "High",
    "assigneeAccountId": "557058:abc123",
    "labels": ["backend", "urgent"],
    "components": ["Authentication"]
  }
```

**Response:**
```json
{
  "success": true,
  "issue": {
    "id": "10001",
    "key": "PROJ-123",
    "self": "https://api.atlassian.com/ex/jira/cloud-id/rest/api/3/issue/10001",
    "url": "https://mysite.atlassian.net/browse/PROJ-123"
  }
}
```

### Get Issue Details

```http
GET /integrations/jira/tickets/PROJ-123
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
{
  "id": "10001",
  "key": "PROJ-123",
  "self": "https://...",
  "url": "https://mysite.atlassian.net/browse/PROJ-123",
  "fields": {
    "summary": "Fix login bug",
    "description": "Users cannot login...",
    "issuetype": {
      "id": "10002",
      "name": "Bug",
      "iconUrl": "https://..."
    },
    "status": {
      "id": "1",
      "name": "To Do",
      "statusCategory": "To Do"
    },
    "priority": {
      "id": "2",
      "name": "High",
      "iconUrl": "https://..."
    },
    "assignee": {
      "accountId": "557058:abc123",
      "displayName": "John Doe",
      "emailAddress": "john@example.com"
    },
    "reporter": {
      "accountId": "557058:def456",
      "displayName": "Jane Smith"
    },
    "labels": ["backend", "urgent"],
    "created": "2025-11-04T10:00:00.000Z",
    "updated": "2025-11-04T11:00:00.000Z"
  }
}
```

### Update Issue

```http
PUT /integrations/jira/tickets/PROJ-123
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "summary": "Fix critical login bug",
    "priority": "Highest",
    "labels": ["backend", "urgent", "security"]
  }
```

**Response:**
```json
{
  "success": true,
  "message": "Issue PROJ-123 updated successfully",
  "url": "https://mysite.atlassian.net/browse/PROJ-123"
}
```

### Delete Issue

```http
DELETE /integrations/jira/tickets/PROJ-123
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
{
  "success": true,
  "message": "Issue PROJ-123 deleted successfully"
}
```

### Get Available Transitions

```http
GET /integrations/jira/tickets/PROJ-123/transitions
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
[
  {
    "id": "11",
    "name": "To Do",
    "to": {
      "id": "1",
      "name": "To Do"
    }
  },
  {
    "id": "21",
    "name": "In Progress",
    "to": {
      "id": "2",
      "name": "In Progress"
    }
  },
  {
    "id": "31",
    "name": "Done",
    "to": {
      "id": "3",
      "name": "Done"
    }
  }
]
```

### Transition Issue

```http
POST /integrations/jira/tickets/PROJ-123/transitions
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "transitionId": "21",
    "comment": "Starting work on this issue",
    "resolution": null
  }
```

**Response:**
```json
{
  "success": true,
  "message": "Issue PROJ-123 transitioned successfully",
  "url": "https://mysite.atlassian.net/browse/PROJ-123"
}
```

### Add Comment

```http
POST /integrations/jira/tickets/PROJ-123/comments
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "body": "This is a comment on the issue",
    "visibility": {
      "type": "role",
      "value": "Administrators"
    }
  }
```

**Response:**
```json
{
  "success": true,
  "comment": {
    "id": "10050",
    "self": "https://...",
    "body": "This is a comment on the issue",
    "author": {
      "accountId": "557058:abc123",
      "displayName": "John Doe"
    },
    "created": "2025-11-04T12:00:00.000Z"
  },
  "url": "https://mysite.atlassian.net/browse/PROJ-123?focusedCommentId=10050"
}
```

### Get Comments

```http
GET /integrations/jira/tickets/PROJ-123/comments
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
```

**Response:**
```json
[
  {
    "id": "10050",
    "body": "This is a comment",
    "author": {
      "accountId": "557058:abc123",
      "displayName": "John Doe"
    },
    "created": "2025-11-04T12:00:00.000Z",
    "updated": "2025-11-04T12:00:00.000Z"
  }
]
```

### Search Issues with JQL

```http
POST /integrations/jira/tickets/search
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "jql": "project = PROJ AND status = 'In Progress' AND assignee = currentUser()",
    "startAt": 0,
    "maxResults": 50,
    "fields": ["summary", "status", "assignee", "priority"],
    "expand": ["changelog"]
  }
```

**Response:**
```json
{
  "startAt": 0,
  "maxResults": 50,
  "total": 3,
  "issues": [
    {
      "id": "10001",
      "key": "PROJ-123",
      "fields": {
        "summary": "Fix login bug",
        "status": { "name": "In Progress" },
        "assignee": { "displayName": "John Doe" },
        "priority": { "name": "High" }
      }
    }
  ]
}
```

**Common JQL Queries:**
```jql
# My open issues
assignee = currentUser() AND status != Done

# High priority bugs
project = PROJ AND type = Bug AND priority = High

# Recently updated
project = PROJ AND updated >= -7d

# Unassigned issues
project = PROJ AND assignee IS EMPTY

# Issues in sprint
project = PROJ AND sprint in openSprints()

# Overdue issues
project = PROJ AND due < now() AND status != Done
```

### Assign Issue

```http
PUT /integrations/jira/tickets/PROJ-123/assignee
Headers:
  x-tenant-id: tenant-123
  x-user-id: user-456
Body:
  {
    "assigneeAccountId": "557058:abc123"
  }
```

**Response:**
```json
{
  "success": true,
  "message": "Issue PROJ-123 assigned successfully",
  "url": "https://mysite.atlassian.net/browse/PROJ-123"
}
```

---

## Webhook Events

### Supported Events

| Event Type | Description |
|------------|-------------|
| `jira:issue_created` | New issue created |
| `jira:issue_updated` | Issue fields updated |
| `jira:issue_deleted` | Issue deleted |
| `comment_created` | Comment added to issue |
| `comment_updated` | Comment edited |
| `comment_deleted` | Comment removed |
| `worklog_updated` | Time logging updated |
| `issue_property_set` | Custom property set |
| `issue_property_deleted` | Custom property removed |

### Webhook Payload Structure

**Issue Created Event:**
```json
{
  "eventType": "jira:issue_created",
  "timestamp": "2025-11-04T12:00:00.000Z",
  "integration": {
    "id": "integration-uuid",
    "name": "Jira - My Site",
    "type": "jira",
    "cloudId": "cloud-id",
    "siteName": "My Jira Site",
    "siteUrl": "https://mysite.atlassian.net"
  },
  "issue": {
    "id": "10001",
    "key": "PROJ-123",
    "self": "https://api.atlassian.com/...",
    "url": "https://mysite.atlassian.net/browse/PROJ-123",
    "summary": "Fix login bug",
    "description": "Users cannot login...",
    "issueType": {
      "id": "10002",
      "name": "Bug",
      "iconUrl": "https://..."
    },
    "status": {
      "id": "1",
      "name": "To Do",
      "statusCategory": "To Do"
    },
    "priority": {
      "id": "2",
      "name": "High"
    },
    "project": {
      "id": "10000",
      "key": "PROJ",
      "name": "My Project"
    },
    "assignee": {
      "accountId": "557058:abc123",
      "displayName": "John Doe",
      "emailAddress": "john@example.com"
    },
    "reporter": {
      "accountId": "557058:def456",
      "displayName": "Jane Smith"
    },
    "labels": ["backend", "urgent"],
    "components": [
      {
        "id": "10100",
        "name": "Authentication"
      }
    ],
    "created": "2025-11-04T12:00:00.000Z",
    "updated": "2025-11-04T12:00:00.000Z"
  },
  "user": {
    "accountId": "557058:def456",
    "displayName": "Jane Smith",
    "emailAddress": "jane@example.com"
  },
  "changelog": null
}
```

**Issue Updated Event:**
```json
{
  "eventType": "jira:issue_updated",
  "timestamp": "2025-11-04T13:00:00.000Z",
  "integration": { /* ... */ },
  "issue": { /* ... */ },
  "user": { /* ... */ },
  "changelog": {
    "id": "12345",
    "items": [
      {
        "field": "status",
        "fieldtype": "jira",
        "fieldId": "status",
        "from": "1",
        "fromString": "To Do",
        "to": "2",
        "toString": "In Progress"
      },
      {
        "field": "assignee",
        "fieldtype": "jira",
        "from": null,
        "fromString": null,
        "to": "557058:abc123",
        "toString": "John Doe"
      }
    ]
  }
}
```

**Comment Created Event:**
```json
{
  "eventType": "comment_created",
  "timestamp": "2025-11-04T14:00:00.000Z",
  "integration": { /* ... */ },
  "issue": {
    "id": "10001",
    "key": "PROJ-123",
    "summary": "Fix login bug"
  },
  "comment": {
    "id": "10050",
    "self": "https://...",
    "body": "This needs to be fixed ASAP",
    "author": {
      "accountId": "557058:ghi789",
      "displayName": "Bob Johnson",
      "emailAddress": "bob@example.com"
    },
    "created": "2025-11-04T14:00:00.000Z",
    "updated": "2025-11-04T14:00:00.000Z"
  },
  "user": {
    "accountId": "557058:ghi789",
    "displayName": "Bob Johnson"
  }
}
```

---

## Use Cases

### 1. Automated Ticket Creation from CI/CD Failures

```typescript
// When a build fails, create a Jira bug automatically
kafkaConsumer.on('pipeline.failed', async (event) => {
  const { pipeline, repository } = event;
  
  // Create Jira bug
  const issue = await jiraTicketService.createIssue(userId, tenantId, {
    projectKey: 'PROJ',
    summary: `Build #${pipeline.buildNumber} failed in ${repository.name}`,
    description: `Pipeline failed at commit ${pipeline.target.commit.hash}\n\nAuthor: ${pipeline.creator.username}\nBranch: ${pipeline.target.refName}`,
    issueType: 'Bug',
    priority: 'High',
    labels: ['ci-cd', 'automated'],
  });
  
  console.log(`Created issue: ${issue.issue.key}`);
});
```

### 2. Sprint Board Automation

```typescript
// Move issues to "In Progress" when developer starts work
async function startWorkOnIssue(issueKey: string) {
  // Get available transitions
  const transitions = await jiraTicketService.getTransitions(userId, tenantId, issueKey);
  
  // Find "In Progress" transition
  const inProgressTransition = transitions.find(t => t.name === 'In Progress');
  
  if (inProgressTransition) {
    await jiraTicketService.transitionIssue(userId, tenantId, issueKey, {
      transitionId: inProgressTransition.id,
      comment: 'Started working on this issue',
    });
  }
}
```

### 3. Issue Notification System

```typescript
// Send Slack notification when high-priority bugs are created
kafkaConsumer.on('jira.issue.created', async (event) => {
  const { issue } = event;
  
  if (issue.issueType.name === 'Bug' && issue.priority.name === 'High') {
    await sendSlackNotification({
      channel: '#bugs',
      text: `🚨 High Priority Bug Created`,
      attachments: [{
        title: issue.summary,
        title_link: issue.url,
        fields: [
          { title: 'Key', value: issue.key, short: true },
          { title: 'Reporter', value: issue.reporter.displayName, short: true },
          { title: 'Project', value: issue.project.name, short: true },
          { title: 'Priority', value: issue.priority.name, short: true },
        ],
        color: 'danger',
      }],
    });
  }
});
```

### 4. Automated Issue Assignment Based on Labels

```typescript
// Auto-assign issues based on labels
kafkaConsumer.on('jira.issue.created', async (event) => {
  const { issue } = event;
  
  // Assignment rules
  const assignmentRules = {
    'backend': '557058:backend-lead',
    'frontend': '557058:frontend-lead',
    'devops': '557058:devops-lead',
  };
  
  // Find matching label
  for (const label of issue.labels) {
    if (assignmentRules[label]) {
      await jiraTicketService.assignIssue(
        userId,
        tenantId,
        issue.key,
        assignmentRules[label]
      );
      break;
    }
  }
});
```

### 5. Issue Metrics Dashboard

```typescript
// Track issue metrics for dashboard
async function getProjectMetrics(projectKey: string) {
  // Get all open issues
  const openIssues = await jiraTicketService.searchIssues(userId, tenantId, {
    jql: `project = ${projectKey} AND status != Done`,
    maxResults: 1000,
  });
  
  // Get bugs
  const bugs = await jiraTicketService.searchIssues(userId, tenantId, {
    jql: `project = ${projectKey} AND type = Bug AND status != Done`,
    maxResults: 1000,
  });
  
  // Get high priority issues
  const highPriority = await jiraTicketService.searchIssues(userId, tenantId, {
    jql: `project = ${projectKey} AND priority = High AND status != Done`,
    maxResults: 1000,
  });
  
  return {
    totalOpen: openIssues.total,
    openBugs: bugs.total,
    highPriorityIssues: highPriority.total,
    averageAge: calculateAverageAge(openIssues.issues),
  };
}
```

### 6. SLA Monitoring

```typescript
// Monitor SLA violations
kafkaConsumer.on('jira.issue.updated', async (event) => {
  const { issue, changelog } = event;
  
  // Check if issue is high priority and unassigned for > 1 hour
  if (issue.priority.name === 'High' && !issue.assignee) {
    const created = new Date(issue.created);
    const now = new Date();
    const hoursSinceCreated = (now.getTime() - created.getTime()) / (1000 * 60 * 60);
    
    if (hoursSinceCreated > 1) {
      // SLA violation - send alert
      await sendAlert({
        severity: 'warning',
        message: `SLA Violation: ${issue.key} unassigned for ${hoursSinceCreated.toFixed(1)} hours`,
        issue: issue.key,
        url: issue.url,
      });
    }
  }
});
```

---

## Best Practices

### 1. Token Management
- Access tokens expire in 1 hour
- System automatically refreshes tokens
- Monitor token expiration and refresh failures
- Implement retry logic for 401 errors

### 2. Rate Limiting
- Jira Cloud: 3 requests/second per app
- Use exponential backoff for 429 responses
- Cache project metadata to reduce API calls
- Batch operations where possible

### 3. Webhook Security
- Verify webhook authenticity via user-agent
- Use HTTPS for webhook endpoints
- Implement IP whitelisting for Atlassian IPs
- Store webhook secrets securely

### 4. Error Handling
- Always validate required fields before creating issues
- Handle custom field validation errors
- Provide meaningful error messages to users
- Log all API errors for debugging

### 5. JQL Best Practices
- Use specific field filters to improve performance
- Limit results with `maxResults`
- Cache frequently used queries
- Use `fields` parameter to fetch only needed data

### 6. Issue Field Mapping
- Validate issue types exist in target project
- Check that custom fields are available
- Handle field visibility restrictions
- Map user account IDs correctly

### 7. Webhook Processing
- Process webhooks asynchronously
- Store raw payloads for audit trail
- Implement idempotency for duplicate events
- Use dead letter queues for failed processing

### 8. Audit Trail
- Log all ticket operations
- Track who made changes
- Store before/after values
- Maintain compliance records

---

## Configuration Reference

### Environment Variables

```env
# Jira OAuth
JIRA_OAUTH_CLIENT_ID=your_client_id
JIRA_OAUTH_CLIENT_SECRET=your_client_secret
JIRA_OAUTH_CALLBACK_URL=http://localhost:7000/integrations/jira/callback

# Application URLs
PUBLIC_URL=https://your-domain.com
FRONTEND_URL=https://your-app.com

# Database
MONGODB_URI=mongodb://localhost:27017/hayrok-integration

# Encryption
ENCRYPTION_KEY=your-32-byte-encryption-key

# Kafka
KAFKA_BROKERS=localhost:9092

# S3/Storage
S3_ENDPOINT=http://localhost:9000
S3_BUCKET=hayrok-integration-payloads
```

### Jira API Endpoints

- **OAuth**: `https://auth.atlassian.com/authorize`
- **Token Exchange**: `https://auth.atlassian.com/oauth/token`
- **Resources**: `https://api.atlassian.com/oauth/token/accessible-resources`
- **API Base**: `https://api.atlassian.com/ex/jira/{cloudId}/rest/api/3`

---

## Troubleshooting

### Common Issues

**Issue**: "No accessible Jira sites found"
- **Cause**: User doesn't have access to any Jira Cloud sites
- **Solution**: Ensure user has access to at least one Jira Cloud instance

**Issue**: "Invalid or expired token"
- **Cause**: Access token expired and refresh failed
- **Solution**: User needs to reconnect their Jira account

**Issue**: "Field validation failed"
- **Cause**: Custom field doesn't exist or is required
- **Solution**: Check project configuration and field requirements

**Issue**: "User not found"
- **Cause**: Account ID doesn't exist in Jira site
- **Solution**: Verify user account ID is correct for the Jira site

**Issue**: "Webhook not received"
- **Cause**: Webhook endpoint not reachable from Atlassian
- **Solution**: Ensure PUBLIC_URL is accessible and uses HTTPS

---

## Summary

The Jira integration provides comprehensive ticket management capabilities:

✅ **OAuth 2.0 Authentication**: Secure token-based authentication  
✅ **Full Ticket CRUD**: Create, read, update, delete issues  
✅ **Status Transitions**: Move issues through workflow  
✅ **Comments**: Add and retrieve issue comments  
✅ **JQL Search**: Powerful query language for finding issues  
✅ **Webhook Events**: Real-time notifications for issue changes  
✅ **Audit Trail**: Complete logging of all operations  
✅ **Multi-tenant**: Isolated data per tenant  
✅ **Token Management**: Automatic refresh handling  

Users can connect their Jira account once and the system handles all subsequent API interactions automatically, including token refresh and error recovery.
