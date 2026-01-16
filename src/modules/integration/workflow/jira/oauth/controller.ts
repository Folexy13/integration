import { Controller, Post, Get, Body, Query, Headers, BadRequestException, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiHeader, ApiBody, ApiQuery } from '@nestjs/swagger';
import { JiraOAuthService } from './service';

@ApiTags('Jira OAuth')
@Controller('integrations/jira')
export class JiraOAuthController {
  private readonly logger = new Logger(JiraOAuthController.name);

  constructor(private readonly jiraOAuthService: JiraOAuthService) {}

  @Post('connect/init')
  @ApiOperation({ 
    summary: 'Initialize Jira OAuth flow',
    description: 'Generates an authorization URL for Jira OAuth 2.0. User should be redirected to this URL to authorize access.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiHeader({ name: 'x-user-id', required: true, description: 'User identifier' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        scopes: {
          type: 'array',
          items: { type: 'string' },
          description: 'OAuth scopes to request',
          example: ['read:jira-work', 'write:jira-work', 'read:jira-user', 'manage:jira-webhook'],
        },
        redirectUrl: {
          type: 'string',
          description: 'Frontend URL to redirect after OAuth completes',
          example: 'https://your-app.com/integrations/callback',
        },
      },
    },
  })
  @ApiResponse({ 
    status: 200, 
    description: 'Authorization URL generated successfully',
    schema: {
      type: 'object',
      properties: {
        authUrl: { type: 'string', example: 'https://auth.atlassian.com/authorize?...' },
        state: { type: 'string', example: 'encrypted-state-token' },
        message: { type: 'string', example: 'Redirect user to authUrl to complete Jira authorization' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Missing required headers or invalid request' })
  async initiateConnection(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() body: { scopes?: string[]; redirectUrl?: string },
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    const { authUrl, state } = await this.jiraOAuthService.generateAuthUrl(
      userId,
      tenantId,
      body.scopes,
      body.redirectUrl,
    );

    return {
      authUrl,
      state,
      message: 'Redirect user to authUrl to complete Jira authorization',
    };
  }

  @Get('callback')
  @ApiOperation({ 
    summary: 'OAuth callback endpoint',
    description: 'Jira redirects here after user authorization. Exchanges authorization code for access token.'
  })
  @ApiQuery({ name: 'code', required: true, description: 'Authorization code from Jira' })
  @ApiQuery({ name: 'state', required: true, description: 'State parameter for CSRF protection' })
  @ApiResponse({ 
    status: 200, 
    description: 'OAuth flow completed successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        integrationId: { type: 'string', example: 'uuid-v4' },
        cloudId: { type: 'string', example: 'cloud-id' },
        siteName: { type: 'string', example: 'My Jira Site' },
        siteUrl: { type: 'string', example: 'https://mysite.atlassian.net' },
        displayName: { type: 'string', example: 'John Doe' },
        redirectUrl: { type: 'string', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'OAuth state expired or invalid' })
  async handleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
  ) {
    if (!code || !state) {
      throw new BadRequestException('code and state parameters are required');
    }

    const result = await this.jiraOAuthService.handleCallback(code, state);

    // If redirectUrl was provided, redirect to frontend
    if (result.redirectUrl) {
      const redirectParams = new URLSearchParams({
        jira: 'success',
        siteName: result.siteName,
        integration_id: result.integrationId,
      });
      
      return {
        ...result,
        redirect: `${result.redirectUrl}?${redirectParams.toString()}`,
      };
    }

    return result;
  }

  @Get('status')
  @ApiOperation({ 
    summary: 'Get Jira connection status',
    description: 'Check if user has connected their Jira account and retrieve connection details.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ 
    status: 200, 
    description: 'Connection status retrieved',
    schema: {
      type: 'object',
      properties: {
        connected: { type: 'boolean' },
        integrationId: { type: 'string', nullable: true },
        cloudId: { type: 'string', nullable: true },
        siteName: { type: 'string', nullable: true },
        siteUrl: { type: 'string', nullable: true },
        displayName: { type: 'string', nullable: true },
        email: { type: 'string', nullable: true },
        avatarUrl: { type: 'string', nullable: true },
        scopes: { type: 'array', items: { type: 'string' } },
        connectedAt: { type: 'string', format: 'date-time', nullable: true },
        webhookUrl: { type: 'string', nullable: true },
        tokenExpiresAt: { type: 'string', format: 'date-time', nullable: true },
      },
    },
  })
  async getConnectionStatus(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraOAuthService.getConnectionStatus(userId, tenantId);
  }

  @Post('disconnect')
  @ApiOperation({ 
    summary: 'Disconnect Jira integration',
    description: 'Deactivate the Jira integration. Tokens remain in database but are marked inactive.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ 
    status: 200, 
    description: 'Jira integration disconnected successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Jira integration disconnected successfully' },
        note: { type: 'string' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Integration not found' })
  async disconnect(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraOAuthService.disconnect(userId, tenantId);
  }
}
