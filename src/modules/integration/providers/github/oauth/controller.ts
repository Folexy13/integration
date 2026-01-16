import {
  Controller,
  Get,
  Query,
  Res,
  BadRequestException,
  Headers,
  Post,
  Body,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiOperation, ApiQuery, ApiResponse, ApiHeader, ApiBody } from '@nestjs/swagger';
import { GitHubOAuthService } from './service';

@ApiTags('GitHub OAuth')
@Controller('integrations/github')
export class GitHubOAuthController {
  constructor(private readonly githubOAuthService: GitHubOAuthService

  ) {}

  /**
   * Step 1: User clicks "Connect GitHub" in the UI
   * This generates the OAuth URL and returns it to frontend
   */
  @Post('connect/init')
  @ApiOperation({ 
    summary: 'Initialize GitHub OAuth flow',
    description: 'Returns the GitHub authorization URL for the user to visit'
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
          example: ['repo', 'read:user', 'read:org', 'admin:repo_hook'],
          description: 'GitHub OAuth scopes to request'
        },
        redirectUrl: {
          type: 'string',
          example: 'https://your-app.com/integrations/callback',
          description: 'Frontend URL to redirect to after OAuth completes'
        }
      }
    }
  })
  @ApiResponse({ 
    status: 200, 
    description: 'OAuth URL generated',
    schema: {
      type: 'object',
      properties: {
        authUrl: { type: 'string', example: 'https://github.com/login/oauth/authorize?...' },
        state: { type: 'string', example: 'encrypted-state-token' }
      }
    }
  })
  async initiateConnection(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body('scopes') scopes?: string[],
    @Body('redirectUrl') redirectUrl?: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    const { authUrl, state } = await this.githubOAuthService.generateAuthUrl(
      userId, 
      tenantId,
      scopes,
      redirectUrl
    );

    return { 
      authUrl, 
      state,
      message: 'Redirect user to authUrl to complete GitHub authorization'
    };
  }

  /**
   * Step 2: GitHub redirects back to this callback
   * This exchanges the code for an access token and stores it
   */
  @Get('callback')
  @ApiOperation({ 
    summary: 'GitHub OAuth callback',
    description: 'Handles the OAuth callback from GitHub, exchanges code for token, and stores it'
  })
  @ApiQuery({ name: 'code', required: true, description: 'GitHub authorization code' })
  @ApiQuery({ name: 'state', required: true, description: 'State parameter for CSRF protection' })
  @ApiResponse({ status: 302, description: 'Redirects to frontend with success/error status' })
  async handleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Res() res: Response,
  ) {
    try {
      if (!code || !state) {
        throw new BadRequestException('Missing code or state parameter');
      }

      // Exchange code for token and store integration
      const result = await this.githubOAuthService.handleCallback(code, state);

      // Redirect back to frontend with success
      const redirectUrl = result.redirectUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
      const successUrl = `${redirectUrl}/integrations?github=success&username=${encodeURIComponent(result.githubUsername)}&integration_id=${result.integrationId}`;
      
      return res.redirect(successUrl);
    } catch (error) {
      console.error('GitHub OAuth callback error:', error);
      
      // Redirect to frontend with error
      const redirectUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const errorUrl = `${redirectUrl}/integrations?github=error&message=${encodeURIComponent(error.message)}`;
      
      return res.redirect(errorUrl);
    }
  }

  /**
   * Get user's GitHub integration status
   */
  @Get('status')
  @ApiOperation({ 
    summary: 'Get GitHub integration status for a user',
    description: 'Check if user has connected their GitHub account'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ 
    status: 200,
    schema: {
      type: 'object',
      properties: {
        connected: { type: 'boolean' },
        username: { type: 'string' },
        scopes: { type: 'array', items: { type: 'string' } },
        connectedAt: { type: 'string', format: 'date-time' }
      }
    }
  })
  async getStatus(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    return this.githubOAuthService.getConnectionStatus(userId, tenantId);
  }

  /**
   * Disconnect GitHub integration
   */
  @Post('disconnect')
  @ApiOperation({ 
    summary: 'Disconnect GitHub integration',
    description: 'Revokes GitHub access and removes stored credentials'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'GitHub integration disconnected successfully' })
  async disconnect(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    await this.githubOAuthService.disconnectIntegration(userId, tenantId);

    return {
      success: true,
      message: 'GitHub integration disconnected successfully',
    };
  }

  /**
   * Setup webhook for a repository
   */
  @Post('webhook/setup')
  @ApiOperation({ 
    summary: 'Setup GitHub webhook for a repository',
    description: 'Automatically creates a webhook in the user\'s GitHub repository using their access token'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['owner', 'repo'],
      properties: {
        owner: { type: 'string', example: 'octocat', description: 'Repository owner' },
        repo: { type: 'string', example: 'Hello-World', description: 'Repository name' },
        events: { 
          type: 'array', 
          items: { type: 'string' },
          example: ['push', 'pull_request', 'issues'],
          description: 'GitHub events to subscribe to'
        }
      }
    }
  })
  @ApiResponse({ 
    status: 200,
    description: 'Webhook created successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        webhookId: { type: 'number' },
        webhookUrl: { type: 'string' }
      }
    }
  })
  async setupWebhook(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body('owner') owner: string,
    @Body('repo') repo: string,
    @Body('events') events?: string[],
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!owner || !repo) {
      throw new BadRequestException('Missing repository owner or name');
    }

    const result = await this.githubOAuthService.setupWebhook(
      userId,
      tenantId,
      owner,
      repo,
      events,
    );

    return result;
  }

  /**
   * List user's repositories
   */
  @Get('repositories')
  @ApiOperation({ 
    summary: 'List user\'s GitHub repositories',
    description: 'Fetches repositories the user has access to using their access token'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'per_page', required: false, type: Number, example: 30 })
  @ApiResponse({ 
    status: 200,
    description: 'List of repositories',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          name: { type: 'string' },
          full_name: { type: 'string' },
          private: { type: 'boolean' },
          html_url: { type: 'string' },
          description: { type: 'string' }
        }
      }
    }
  })
  async listRepositories(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Query('page') page?: number,
    @Query('per_page') perPage?: number,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    return this.githubOAuthService.listRepositories(
      userId,
      tenantId,
      page || 1,
      perPage || 30,
    );
  }
}
