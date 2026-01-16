import {
  Controller,
  Post,
  Body,
  Headers,
  Param,
  HttpCode,
  HttpStatus,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiHeader, ApiBody } from '@nestjs/swagger';
import { WebhookService } from './webhook.service';
import { WebhookGuard } from './guards/webhook.guard';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { GithubWebhookPayloadDto } from './dto/github-webhook.dto';
import { 
  SnykWebhookDto, 
  SlackWebhookDto, 
  JiraWebhookDto, 
  GitlabWebhookDto, 
  TrivyWebhookDto,
  GenericWebhookDto 
} from './dto/webhook-payloads.dto';

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhookController {
  constructor(private readonly webhookService: WebhookService) {}

  @Post('snyk')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive Snyk webhook events' })
  @ApiHeader({ name: 'x-hub-signature', description: 'Snyk webhook signature', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: SnykWebhookDto, description: 'Snyk webhook payload' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  @ApiResponse({ status: 400, description: 'Invalid webhook payload' })
  @ApiResponse({ status: 401, description: 'Invalid signature' })
  async handleSnykWebhook(
    @Body() payload: SnykWebhookDto,
    @Headers('x-hub-signature') signature: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    return this.webhookService.processWebhook('snyk', payload, signature, tenantId);
  }

  @Post('github')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ 
    summary: 'Receive GitHub webhook events',
    description: 'Handles GitHub webhook events including push, pull_request, issues, etc.'
  })
  @ApiHeader({ name: 'x-hub-signature-256', description: 'GitHub webhook signature (SHA256 HMAC)', required: true, schema: { example: 'sha256=abc123...' } })
  @ApiHeader({ name: 'x-github-event', description: 'GitHub event type (e.g., push, pull_request, issues)', required: true, schema: { example: 'push' } })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true, schema: { example: 'tenant-123' } })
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
          repository: { id: 123, full_name: 'user/repo', html_url: 'https://github.com/user/repo' },
          pusher: { login: 'username', id: 456 },
          commits: []
        }
      },
      pull_request: {
        summary: 'Pull request event',
        value: {
          action: 'opened',
          pull_request: { number: 1, state: 'open', title: 'Fix bug', html_url: 'https://github.com/user/repo/pull/1' },
          repository: { id: 123, full_name: 'user/repo' }
        }
      }
    }
  })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  @ApiResponse({ status: 400, description: 'Invalid webhook payload' })
  @ApiResponse({ status: 401, description: 'Invalid signature' })
  async handleGithubWebhook(
    @Body() payload: any,
    @Headers('x-hub-signature-256') signature: string,
    @Headers('x-github-event') eventType: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    return this.webhookService.processWebhook('github', payload, signature, tenantId, {
      eventType,
    });
  }

  @Post('gitlab')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive GitLab webhook events' })
  @ApiHeader({ name: 'x-gitlab-token', description: 'GitLab webhook token', required: true })
  @ApiHeader({ name: 'x-gitlab-event', description: 'GitLab event type', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: GitlabWebhookDto, description: 'GitLab webhook payload' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  async handleGitlabWebhook(
    @Body() payload: GitlabWebhookDto,
    @Headers('x-gitlab-token') token: string,
    @Headers('x-gitlab-event') eventType: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    return this.webhookService.processWebhook('gitlab', payload, token, tenantId, {
      eventType,
    });
  }

  @Post('jira')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive Jira webhook events' })
  @ApiHeader({ name: 'x-atlassian-webhook-signature', description: 'Jira webhook signature', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: JiraWebhookDto, description: 'Jira webhook payload' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  async handleJiraWebhook(
    @Body() payload: JiraWebhookDto,
    @Headers('x-atlassian-webhook-signature') signature: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    const eventType = payload.webhookEvent || (payload as any).issue_event_type_name;
    return this.webhookService.processWebhook('jira', payload, signature, tenantId, {
      eventType,
    });
  }

  @Post('slack')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive Slack webhook events and interactions' })
  @ApiHeader({ name: 'x-slack-signature', description: 'Slack request signature', required: true })
  @ApiHeader({ name: 'x-slack-request-timestamp', description: 'Slack request timestamp', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: SlackWebhookDto, description: 'Slack webhook payload' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  async handleSlackWebhook(
    @Body() payload: SlackWebhookDto,
    @Headers('x-slack-signature') signature: string,
    @Headers('x-slack-request-timestamp') timestamp: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    // Handle Slack URL verification challenge
    if (payload.type === 'url_verification') {
      return { challenge: (payload as any).challenge };
    }

    return this.webhookService.processWebhook('slack', payload, signature, tenantId, {
      timestamp,
    });
  }

  @Post('dependabot')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive Dependabot webhook events (GitHub format)' })
  @ApiHeader({ name: 'x-hub-signature-256', description: 'GitHub webhook signature', required: true })
  @ApiHeader({ name: 'x-github-event', description: 'GitHub event type', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: GithubWebhookPayloadDto, description: 'Dependabot webhook payload (GitHub format)' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  async handleDependabotWebhook(
    @Body() payload: any,
    @Headers('x-hub-signature-256') signature: string,
    @Headers('x-github-event') eventType: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    return this.webhookService.processWebhook('dependabot', payload, signature, tenantId, {
      eventType,
    });
  }

  @Post('trivy')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive Trivy scan results' })
  @ApiHeader({ name: 'x-webhook-signature', description: 'Trivy webhook signature', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: TrivyWebhookDto, description: 'Trivy scan results payload' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  async handleTrivyWebhook(
    @Body() payload: TrivyWebhookDto,
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-tenant-id') tenantId: string,
  ) {
    return this.webhookService.processWebhook('trivy', payload, signature, tenantId);
  }

  @Post('generic/:provider')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @ApiOperation({ summary: 'Receive generic webhook events from custom providers' })
  @ApiParam({ name: 'provider', description: 'Provider identifier', example: 'my-custom-provider' })
  @ApiHeader({ name: 'x-webhook-signature', description: 'Webhook signature for verification', required: true })
  @ApiHeader({ name: 'x-tenant-id', description: 'Tenant identifier', required: true })
  @ApiBody({ type: GenericWebhookDto, description: 'Generic webhook payload' })
  @ApiResponse({ status: 200, description: 'Webhook processed successfully' })
  @ApiResponse({ status: 400, description: 'Missing webhook signature' })
  async handleGenericWebhook(
    @Param('provider') provider: string,
    @Body() payload: any,
    @Headers() headers: Record<string, string>,
    @TenantId() tenantId: string,
  ) {
    const signature = headers['x-webhook-signature'] || headers['x-signature'];
    
    if (!signature) {
      throw new BadRequestException('Missing webhook signature');
    }

    return this.webhookService.processWebhook(provider, payload, signature, tenantId, {
      headers,
    });
  }
}