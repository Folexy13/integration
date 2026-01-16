import {
  Controller,
  Post,
  Body,
  Headers,
  Param,
  HttpCode,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiHeader, ApiBody } from '@nestjs/swagger';

import { GithubWebhookPayloadDto } from '@/modules/webhook/dto/github-webhook.dto';
import { GitHubWebhookService } from './service';

@ApiTags('GitHub Webhooks')
@Controller('webhooks/github')
export class GitHubWebhookController {
  private readonly logger = new Logger(GitHubWebhookController.name);

  constructor(private readonly githubWebhookService: GitHubWebhookService) {}

  @Post(':tenantId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ 
    summary: 'Receive GitHub webhook events',
    description: 'Handles GitHub webhook events including push, pull_request, issues, etc. Each tenant has a unique webhook URL.'
  })
  @ApiParam({ 
    name: 'tenantId', 
    description: 'Tenant identifier', 
    example: 'tenant-123' 
  })
  @ApiHeader({ 
    name: 'x-hub-signature-256', 
    description: 'GitHub webhook signature (SHA256 HMAC)', 
    required: true, 
    schema: { example: 'sha256=abc123...' } 
  })
  @ApiHeader({ 
    name: 'x-github-event', 
    description: 'GitHub event type (e.g., push, pull_request, issues)', 
    required: true, 
    schema: { example: 'push' } 
  })
  @ApiHeader({ 
    name: 'x-github-delivery', 
    description: 'Unique identifier for this delivery', 
    required: false, 
    schema: { example: '12345678-1234-1234-1234-123456789abc' } 
  })
  @ApiBody({ 
    type: GithubWebhookPayloadDto, 
    description: 'GitHub webhook payload (varies by event type)',
    examples: {
      push: {
        summary: 'Push event',
        value: {
          ref: 'refs/heads/main',
          before: 'abc123',
          after: 'def456',
          repository: { 
            id: 123, 
            full_name: 'user/repo', 
            html_url: 'https://github.com/user/repo' 
          },
          pusher: { login: 'username', id: 456 },
          commits: []
        }
      },
      pull_request: {
        summary: 'Pull request event',
        value: {
          action: 'opened',
          pull_request: { 
            number: 1, 
            state: 'open', 
            title: 'Fix bug', 
            html_url: 'https://github.com/user/repo/pull/1' 
          },
          repository: { id: 123, full_name: 'user/repo' }
        }
      },
      issues: {
        summary: 'Issue event',
        value: {
          action: 'opened',
          issue: {
            number: 1,
            title: 'Bug report',
            state: 'open',
            html_url: 'https://github.com/user/repo/issues/1'
          },
          repository: { id: 123, full_name: 'user/repo' }
        }
      }
    }
  })
  @ApiResponse({ 
    status: 200, 
    description: 'Webhook processed successfully',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Webhook ingress ID' },
        status: { type: 'string', example: 'accepted' }
      }
    }
  })
  @ApiResponse({ status: 400, description: 'Invalid webhook payload' })
  @ApiResponse({ status: 401, description: 'Invalid signature' })
  async handleGitHubWebhook(
    @Param('tenantId') tenantId: string,
    @Body() payload: any,
    @Headers('x-hub-signature-256') signature: string,
    @Headers('x-github-event') eventType: string,
    @Headers('x-github-delivery') deliveryId?: string,
  ) {
    this.logger.log(
      `Received GitHub webhook: ${eventType} for tenant ${tenantId} (delivery: ${deliveryId})`
    );

    return this.githubWebhookService.processGitHubWebhook(
      tenantId,
      payload,
      signature,
      eventType,
      deliveryId,
    );
  }

  @Post(':tenantId/ping')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ 
    summary: 'Handle GitHub webhook ping event',
    description: 'Responds to GitHub ping events sent when webhook is created or tested'
  })
  @ApiParam({ name: 'tenantId', description: 'Tenant identifier' })
  @ApiResponse({ 
    status: 200, 
    description: 'Ping acknowledged',
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string', example: 'pong' }
      }
    }
  })
  async handlePing(
    @Param('tenantId') tenantId: string,
    @Body() payload: any,
  ) {
    this.logger.log(`Received GitHub ping for tenant ${tenantId}`);
    
    return {
      message: 'pong',
      zen: payload?.zen,
      hook_id: payload?.hook_id,
    };
  }
}
