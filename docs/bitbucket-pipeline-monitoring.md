# Bitbucket Pipeline Monitoring

This guide covers how to monitor CI/CD pipelines for Bitbucket repositories using both REST API endpoints and real-time webhook events.

## Table of Contents

1. [Overview](#overview)
2. [Prerequisites](#prerequisites)
3. [API Endpoints](#api-endpoints)
4. [Webhook Events](#webhook-events)
5. [Pipeline States](#pipeline-states)
6. [Use Cases](#use-cases)
7. [Event Transformation](#event-transformation)
8. [Error Handling](#error-handling)

## Overview

The Bitbucket Pipeline Monitoring feature provides two complementary ways to track CI/CD pipeline execution:

- **REST API**: Poll for pipeline status, retrieve build logs, and manage running pipelines
- **Webhooks**: Receive real-time notifications when pipeline events occur

This enables you to:
- Build deployment dashboards
- Send build failure notifications
- Track deployment metrics
- Automate post-deployment tasks
- Debug build failures

## Prerequisites

### Required OAuth Scopes

When connecting Bitbucket, the following scopes must be requested:

```typescript
const scopes = [
  'repository',        // Read repository information
  'repository:write',  // Write to repositories (required for some pipeline operations)
  'webhook',           // Manage webhooks
  'pipeline',          // Read pipeline data
  'pipeline:variable', // Read pipeline variables (optional)
];
```

### Enabled Webhook Events

The following webhook events are automatically enabled when setting up the integration:

**Pipeline Execution Events:**
- `pipeline:started` - Pipeline begins execution
- `pipeline:in_progress` - Pipeline is running
- `pipeline:successful` - Pipeline completed successfully
- `pipeline:failed` - Pipeline failed
- `pipeline:stopped` - Pipeline manually stopped
- `pipeline:error` - Pipeline encountered an error

**Pipeline Step Events:**
- `pipeline:step_started` - Build step begins
- `pipeline:step_completed` - Build step completes successfully
- `pipeline:step_failed` - Build step fails

**Commit Status Events:**
- `repo:commit_status_created` - External CI tool reports status
- `repo:commit_status_updated` - External CI tool updates status

## API Endpoints

### 1. List Repository Pipelines

**Endpoint:** `GET /integrations/bitbucket/pipelines/:workspace/:repoSlug`

Retrieve a paginated list of pipelines for a repository.

**Headers:**
```
x-user-id: <userId>
x-tenant-id: <tenantId>
```

**Query Parameters:**
- `sort` (optional): Sort order - `'-created_on'` (newest first, default) or `'+created_on'` (oldest first)
- `page` (optional): Page number (default: 1)
- `pagelen` (optional): Results per page (default: 10, max: 100)

**Example Request:**
```bash
curl -X GET "https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo?sort=-created_on&page=1&pagelen=20" \
  -H "x-user-id: user123" \
  -H "x-tenant-id: tenant123"
```

**Response:**
```json
{
  "page": 1,
  "pagelen": 20,
  "size": 150,
  "values": [
    {
      "uuid": "{pipeline-uuid}",
      "build_number": 42,
      "state": {
        "name": "COMPLETED",
        "result": {
          "name": "SUCCESSFUL"
        }
      },
      "created_on": "2024-01-15T10:30:00Z",
      "completed_on": "2024-01-15T10:35:00Z",
      "build_seconds_used": 300,
      "trigger": {
        "name": "PUSH",
        "type": "trigger"
      },
      "target": {
        "type": "pipeline_ref_target",
        "ref_type": "branch",
        "ref_name": "main",
        "commit": {
          "hash": "abc123",
          "message": "Deploy new feature"
        }
      }
    }
  ]
}
```

### 2. Get Pipeline Details

**Endpoint:** `GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid`

Retrieve detailed information about a specific pipeline.

**Example Request:**
```bash
curl -X GET "https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo/{pipeline-uuid}" \
  -H "x-user-id: user123" \
  -H "x-tenant-id: tenant123"
```

**Response:**
```json
{
  "uuid": "{pipeline-uuid}",
  "build_number": 42,
  "state": {
    "name": "COMPLETED",
    "result": {
      "name": "SUCCESSFUL"
    }
  },
  "created_on": "2024-01-15T10:30:00Z",
  "completed_on": "2024-01-15T10:35:00Z",
  "build_seconds_used": 300,
  "target": {
    "type": "pipeline_ref_target",
    "ref_type": "branch",
    "ref_name": "main",
    "commit": {
      "hash": "abc123",
      "author": {
        "raw": "John Doe <john@example.com>"
      },
      "message": "Deploy new feature",
      "date": "2024-01-15T10:25:00Z"
    },
    "selector": {
      "type": "default"
    }
  },
  "creator": {
    "display_name": "John Doe",
    "uuid": "{user-uuid}",
    "username": "johndoe"
  },
  "links": {
    "self": {
      "href": "https://api.bitbucket.org/2.0/repositories/workspace/repo/pipelines/42"
    },
    "steps": {
      "href": "https://api.bitbucket.org/2.0/repositories/workspace/repo/pipelines/42/steps/"
    }
  }
}
```

### 3. Get Pipeline Steps

**Endpoint:** `GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid/steps`

Retrieve the build, test, and deploy steps for a pipeline.

**Example Request:**
```bash
curl -X GET "https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo/{pipeline-uuid}/steps" \
  -H "x-user-id: user123" \
  -H "x-tenant-id: tenant123"
```

**Response:**
```json
{
  "values": [
    {
      "uuid": "{step-uuid-1}",
      "name": "Build",
      "state": {
        "name": "COMPLETED",
        "result": {
          "name": "SUCCESSFUL"
        }
      },
      "started_on": "2024-01-15T10:30:30Z",
      "completed_on": "2024-01-15T10:32:00Z",
      "duration_in_seconds": 90,
      "script_commands": [
        {
          "command": "npm install",
          "name": "npm install"
        },
        {
          "command": "npm run build",
          "name": "npm run build"
        }
      ],
      "image": {
        "name": "node:18"
      }
    },
    {
      "uuid": "{step-uuid-2}",
      "name": "Test",
      "state": {
        "name": "COMPLETED",
        "result": {
          "name": "SUCCESSFUL"
        }
      },
      "started_on": "2024-01-15T10:32:05Z",
      "completed_on": "2024-01-15T10:34:00Z",
      "duration_in_seconds": 115,
      "script_commands": [
        {
          "command": "npm test",
          "name": "npm test"
        }
      ]
    }
  ]
}
```

### 4. Get Step Logs

**Endpoint:** `GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid/steps/:stepUuid/logs`

Retrieve console logs for a specific pipeline step.

**Example Request:**
```bash
curl -X GET "https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo/{pipeline-uuid}/steps/{step-uuid}/logs" \
  -H "x-user-id: user123" \
  -H "x-tenant-id: tenant123"
```

**Response:**
```
+ npm install
added 324 packages in 12s

+ npm run build
> my-app@1.0.0 build
> tsc

Build successful!

+ npm test
> my-app@1.0.0 test
> jest

PASS  src/app.test.ts
  ✓ should create instance (5 ms)
  ✓ should handle requests (12 ms)

Test Suites: 1 passed, 1 total
Tests:       2 passed, 2 total
```

### 5. Stop Pipeline

**Endpoint:** `POST /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid/stop`

Stop a running pipeline.

**Example Request:**
```bash
curl -X POST "https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo/{pipeline-uuid}/stop" \
  -H "x-user-id: user123" \
  -H "x-tenant-id: tenant123"
```

**Response:**
```json
{
  "message": "Pipeline stopped successfully"
}
```

### 6. Check Pipeline Configuration

**Endpoint:** `GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/config`

Check if Bitbucket Pipelines is enabled for the repository.

**Example Request:**
```bash
curl -X GET "https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo/config" \
  -H "x-user-id: user123" \
  -H "x-tenant-id: tenant123"
```

**Response:**
```json
{
  "enabled": true,
  "has_pipelines": true
}
```

## Webhook Events

### Pipeline Event Structure

When a pipeline event occurs, the webhook payload is transformed into a standardized format:

```json
{
  "eventType": "pipeline.started",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "integration": {
    "id": "integration-uuid",
    "name": "Bitbucket - johndoe",
    "type": "bitbucket"
  },
  "repository": {
    "uuid": "{repo-uuid}",
    "name": "my-repo",
    "fullName": "my-workspace/my-repo",
    "workspace": "my-workspace",
    "isPrivate": true,
    "htmlUrl": "https://bitbucket.org/my-workspace/my-repo"
  },
  "pipeline": {
    "uuid": "{pipeline-uuid}",
    "buildNumber": 42,
    "state": "IN_PROGRESS",
    "result": null,
    "createdOn": "2024-01-15T10:30:00Z",
    "completedOn": null,
    "durationInSeconds": null,
    "buildSecondsUsed": 0,
    "trigger": {
      "name": "PUSH",
      "type": "trigger"
    },
    "target": {
      "type": "pipeline_ref_target",
      "refType": "branch",
      "refName": "main",
      "commit": {
        "hash": "abc123def456",
        "message": "Deploy new feature",
        "author": "John Doe <john@example.com>",
        "date": "2024-01-15T10:25:00Z"
      },
      "selector": {
        "type": "default"
      }
    },
    "creator": {
      "displayName": "John Doe",
      "uuid": "{user-uuid}",
      "username": "johndoe"
    },
    "links": {
      "self": "https://api.bitbucket.org/2.0/repositories/workspace/repo/pipelines/42",
      "steps": "https://api.bitbucket.org/2.0/repositories/workspace/repo/pipelines/42/steps/"
    }
  },
  "actor": {
    "username": "johndoe",
    "displayName": "John Doe",
    "uuid": "{user-uuid}",
    "accountId": "account-id"
  },
  "rawPayload": { /* Original Bitbucket webhook payload */ }
}
```

### Pipeline Step Event Structure

```json
{
  "eventType": "pipeline.step.completed",
  "timestamp": "2024-01-15T10:32:00.000Z",
  "integration": {
    "id": "integration-uuid",
    "name": "Bitbucket - johndoe",
    "type": "bitbucket"
  },
  "repository": {
    "uuid": "{repo-uuid}",
    "name": "my-repo",
    "fullName": "my-workspace/my-repo",
    "workspace": "my-workspace"
  },
  "pipeline": {
    "uuid": "{pipeline-uuid}",
    "buildNumber": 42
  },
  "step": {
    "uuid": "{step-uuid}",
    "name": "Build",
    "state": "COMPLETED",
    "result": "SUCCESSFUL",
    "startedOn": "2024-01-15T10:30:30Z",
    "completedOn": "2024-01-15T10:32:00Z",
    "durationInSeconds": 90,
    "scriptCommands": [
      {
        "command": "npm install",
        "name": "npm install"
      },
      {
        "command": "npm run build",
        "name": "npm run build"
      }
    ],
    "image": {
      "name": "node:18"
    },
    "setupCommands": [],
    "links": {
      "self": "https://api.bitbucket.org/2.0/repositories/workspace/repo/pipelines/42/steps/1",
      "log": "https://api.bitbucket.org/2.0/repositories/workspace/repo/pipelines/42/steps/1/log"
    }
  },
  "rawPayload": { /* Original Bitbucket webhook payload */ }
}
```

### Commit Status Event Structure

For external CI tools (Jenkins, CircleCI, etc.) that report status to Bitbucket:

```json
{
  "eventType": "repo.commit_status.created",
  "timestamp": "2024-01-15T10:32:00.000Z",
  "integration": {
    "id": "integration-uuid",
    "name": "Bitbucket - johndoe",
    "type": "bitbucket"
  },
  "repository": {
    "uuid": "{repo-uuid}",
    "name": "my-repo",
    "fullName": "my-workspace/my-repo",
    "workspace": "my-workspace"
  },
  "commitStatus": {
    "uuid": "{status-uuid}",
    "key": "jenkins-build",
    "name": "Jenkins Build",
    "description": "Build completed successfully",
    "state": "SUCCESSFUL",
    "url": "https://jenkins.example.com/job/my-repo/42",
    "refname": "main",
    "commit": {
      "hash": "abc123def456",
      "type": "commit"
    },
    "createdOn": "2024-01-15T10:30:00Z",
    "updatedOn": "2024-01-15T10:32:00Z"
  },
  "rawPayload": { /* Original Bitbucket webhook payload */ }
}
```

## Pipeline States

### Pipeline State Values

- **`PENDING`**: Pipeline is queued and waiting to start
- **`IN_PROGRESS`**: Pipeline is currently running
- **`PAUSED`**: Pipeline is paused (manual approval required)
- **`COMPLETED`**: Pipeline finished execution

### Pipeline Result Values (when state is COMPLETED)

- **`SUCCESSFUL`**: All steps passed
- **`FAILED`**: One or more steps failed
- **`ERROR`**: Pipeline encountered an error
- **`STOPPED`**: Pipeline was manually stopped

### Step State Values

- **`PENDING`**: Step is queued
- **`IN_PROGRESS`**: Step is running
- **`COMPLETED`**: Step finished

### Step Result Values (when state is COMPLETED)

- **`SUCCESSFUL`**: Step passed
- **`FAILED`**: Step failed
- **`ERROR`**: Step encountered an error
- **`STOPPED`**: Step was stopped

## Use Cases

### 1. Build Status Dashboard

Track pipeline success rates across all repositories:

```typescript
// Fetch recent pipelines for a repository
const response = await fetch(
  'https://api.example.com/integrations/bitbucket/pipelines/my-workspace/my-repo?pagelen=50',
  {
    headers: {
      'x-user-id': userId,
      'x-tenant-id': tenantId,
    },
  }
);

const data = await response.json();

// Calculate success rate
const total = data.values.length;
const successful = data.values.filter(
  p => p.state.result?.name === 'SUCCESSFUL'
).length;

const successRate = (successful / total) * 100;
console.log(`Build success rate: ${successRate.toFixed(1)}%`);
```

### 2. Build Failure Notifications

Subscribe to pipeline webhook events and send notifications:

```typescript
// Kafka consumer listening to pipeline events
kafkaConsumer.on('pipeline.failed', async (event) => {
  const { pipeline, repository } = event;
  
  // Get failed step logs
  const steps = await getPipelineSteps(
    repository.workspace,
    repository.name,
    pipeline.uuid
  );
  
  const failedSteps = steps.values.filter(
    s => s.state.result?.name === 'FAILED'
  );
  
  for (const step of failedSteps) {
    const logs = await getStepLogs(
      repository.workspace,
      repository.name,
      pipeline.uuid,
      step.uuid
    );
    
    // Send notification with logs
    await sendSlackNotification({
      channel: '#build-failures',
      text: `Pipeline ${pipeline.buildNumber} failed in ${repository.fullName}`,
      attachments: [{
        title: `Step: ${step.name}`,
        text: logs.substring(logs.lastIndexOf('\n', 1000)), // Last 1000 chars
        color: 'danger',
      }],
    });
  }
});
```

### 3. Deployment Tracking

Monitor production deployments:

```typescript
// Track deployments to production
kafkaConsumer.on('pipeline.successful', async (event) => {
  const { pipeline, repository } = event;
  
  // Check if this is a production deployment
  if (pipeline.target.refName === 'main' || 
      pipeline.target.refName === 'production') {
    
    // Get pipeline details to check for deployment steps
    const details = await getPipeline(
      repository.workspace,
      repository.name,
      pipeline.uuid
    );
    
    const steps = await getPipelineSteps(
      repository.workspace,
      repository.name,
      pipeline.uuid
    );
    
    const deployStep = steps.values.find(s => 
      s.name.toLowerCase().includes('deploy')
    );
    
    if (deployStep) {
      // Record deployment in monitoring system
      await recordDeployment({
        repository: repository.fullName,
        buildNumber: pipeline.buildNumber,
        commitHash: pipeline.target.commit.hash,
        deployedAt: pipeline.completedOn,
        duration: pipeline.durationInSeconds,
        deployedBy: pipeline.creator.username,
      });
      
      // Send success notification
      await sendSlackNotification({
        channel: '#deployments',
        text: `✅ Deployment successful: ${repository.fullName}`,
        attachments: [{
          fields: [
            { title: 'Build', value: `#${pipeline.buildNumber}`, short: true },
            { title: 'Commit', value: pipeline.target.commit.hash.substring(0, 7), short: true },
            { title: 'Author', value: pipeline.target.commit.author, short: true },
            { title: 'Duration', value: `${pipeline.durationInSeconds}s`, short: true },
          ],
        }],
      });
    }
  }
});
```

### 4. Build Performance Monitoring

Track build duration trends:

```typescript
// Collect build metrics
kafkaConsumer.on('pipeline.successful', async (event) => {
  const { pipeline, repository } = event;
  
  // Record metrics
  await metrics.recordPipelineDuration(
    repository.fullName,
    pipeline.buildNumber,
    pipeline.durationInSeconds
  );
  
  // Check for performance degradation
  const recentBuilds = await metrics.getRecentBuilds(repository.fullName, 10);
  const avgDuration = recentBuilds.reduce((sum, b) => sum + b.duration, 0) / recentBuilds.length;
  
  if (pipeline.durationInSeconds > avgDuration * 1.5) {
    // Alert on 50% slower than average
    await sendAlert({
      severity: 'warning',
      message: `Build ${pipeline.buildNumber} took ${pipeline.durationInSeconds}s (avg: ${avgDuration.toFixed(0)}s)`,
      repository: repository.fullName,
    });
  }
});
```

### 5. Automated Pipeline Cancellation

Stop pipelines that exceed time limits:

```typescript
// Monitor long-running pipelines
kafkaConsumer.on('pipeline.started', async (event) => {
  const { pipeline, repository } = event;
  
  // Set timeout for 30 minutes
  setTimeout(async () => {
    // Check if pipeline is still running
    const current = await getPipeline(
      repository.workspace,
      repository.name,
      pipeline.uuid
    );
    
    if (current.state.name === 'IN_PROGRESS') {
      // Stop the pipeline
      await stopPipeline(
        repository.workspace,
        repository.name,
        pipeline.uuid
      );
      
      await sendAlert({
        severity: 'error',
        message: `Pipeline ${pipeline.buildNumber} exceeded 30-minute limit and was stopped`,
        repository: repository.fullName,
      });
    }
  }, 30 * 60 * 1000); // 30 minutes
});
```

## Event Transformation

All webhook events are transformed before being published to Kafka:

1. **Webhook Ingress**: Raw payload stored in MongoDB
2. **S3 Archive**: Complete payload archived to S3 for audit trail
3. **Event Transformation**: Payload standardized to consistent format
4. **Kafka Publishing**: Transformed event published to integration topics
5. **Audit Logging**: Event recorded in audit log

This ensures:
- **Consistency**: All events follow the same structure
- **Reliability**: Raw payloads preserved for debugging
- **Scalability**: Events can be consumed by multiple services
- **Auditability**: Complete trail of all pipeline activities

## Error Handling

### Token Expiration

Bitbucket access tokens expire every 2 hours. The service automatically:
1. Checks token expiration before API calls
2. Refreshes token if within 5 minutes of expiry
3. Updates stored credentials with new token
4. Retries failed request with fresh token

### Rate Limiting

Bitbucket API has rate limits. Handle accordingly:

```typescript
try {
  const pipelines = await getPipelines(workspace, repoSlug);
} catch (error) {
  if (error.response?.status === 429) {
    // Rate limited - retry after delay
    const retryAfter = error.response.headers['retry-after'] || 60;
    await sleep(retryAfter * 1000);
    // Retry request
  }
}
```

### Webhook Verification

Bitbucket doesn't support HMAC signatures. Verify webhooks by:
1. Checking `User-Agent` header (starts with `Bitbucket-Webhooks/`)
2. Validating payload structure
3. Whitelisting Bitbucket IP ranges (optional)

### Missing Pipeline Configuration

If `bitbucket-pipelines.yml` is missing:

```typescript
const config = await getPipelineConfig(workspace, repoSlug);

if (!config.enabled) {
  console.warn(`Pipelines not enabled for ${workspace}/${repoSlug}`);
  // Prompt user to enable pipelines or add bitbucket-pipelines.yml
}
```

## Best Practices

1. **Use Webhooks for Real-time Updates**: Prefer webhooks over polling for immediate notifications
2. **Poll for Historical Data**: Use REST API to fetch pipeline history and build trends
3. **Cache Pipeline Data**: Store pipeline results locally to avoid repeated API calls
4. **Handle Failures Gracefully**: Always implement retry logic with exponential backoff
5. **Monitor Token Expiration**: Track when tokens expire and refresh proactively
6. **Archive Raw Payloads**: Keep original webhook payloads for debugging
7. **Set Timeouts**: Implement timeouts for long-running pipeline operations
8. **Filter Events**: Only process relevant pipeline events to reduce noise

## Related Documentation

- [Bitbucket OAuth Flow](./bitbucket-oauth-flow.md) - OAuth setup and authentication
- [Bitbucket Implementation Summary](./bitbucket-implementation-summary.md) - Complete implementation overview
- [GitHub vs Bitbucket Comparison](./github-bitbucket-comparison.md) - Feature comparison

## References

- [Bitbucket Pipelines API Documentation](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/)
- [Bitbucket Webhook Events](https://support.atlassian.com/bitbucket-cloud/docs/event-payloads/)
- [Bitbucket OAuth Scopes](https://developer.atlassian.com/cloud/bitbucket/rest/intro/#authentication)
