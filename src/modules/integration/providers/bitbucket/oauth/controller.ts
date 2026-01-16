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
import { BitbucketOAuthService } from './service';

@ApiTags('Bitbucket OAuth')
@Controller('integrations/bitbucket')
export class BitbucketOAuthController {
  constructor(private readonly bitbucketOAuthService: BitbucketOAuthService) {}

  /**
   * Step 1: User clicks "Connect Bitbucket" in the UI
   * This generates the OAuth URL and returns it to frontend
   */
  @Post('connect/init')
  @ApiOperation({ 
    summary: 'Initialize Bitbucket OAuth flow',
    description: 'Returns the Bitbucket authorization URL for the user to visit'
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
          example: ['repository', 'repository:write', 'webhook', 'account'],
          description: 'Bitbucket OAuth scopes to request'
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
        authUrl: { type: 'string', example: 'https://bitbucket.org/site/oauth2/authorize?...' },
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

    const { authUrl, state } = await this.bitbucketOAuthService.generateAuthUrl(
      userId, 
      tenantId,
      scopes,
      redirectUrl
    );

    return { 
      authUrl, 
      state,
      message: 'Redirect user to authUrl to complete Bitbucket authorization'
    };
  }

  /**
   * Step 2: Bitbucket redirects back to this callback
   * This exchanges the code for an access token and stores it
   */
  @Get('callback')
  @ApiOperation({ 
    summary: 'Bitbucket OAuth callback',
    description: 'Handles the OAuth callback from Bitbucket, exchanges code for token, and stores it'
  })
  @ApiQuery({ name: 'code', required: true, description: 'Bitbucket authorization code' })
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
      const result = await this.bitbucketOAuthService.handleCallback(code, state);

      // Redirect back to frontend with success
      const redirectUrl = result.redirectUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
      const successUrl = `${redirectUrl}/integrations?bitbucket=success&username=${encodeURIComponent(result.bitbucketUsername)}&integration_id=${result.integrationId}`;
      
      return res.redirect(successUrl);
    } catch (error) {
      console.error('Bitbucket OAuth callback error:', error);
      
      // Redirect to frontend with error
      const redirectUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const errorUrl = `${redirectUrl}/integrations?bitbucket=error&message=${encodeURIComponent(error.message)}`;
      
      return res.redirect(errorUrl);
    }
  }

  /**
   * Get user's Bitbucket integration status
   */
  @Get('status')
  @ApiOperation({ 
    summary: 'Get Bitbucket integration status for a user',
    description: 'Check if user has connected their Bitbucket account'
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
        displayName: { type: 'string' },
        scopes: { type: 'array', items: { type: 'string' } },
        connectedAt: { type: 'string', format: 'date-time' },
        tokenExpiresAt: { type: 'string', format: 'date-time' }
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

    return this.bitbucketOAuthService.getConnectionStatus(userId, tenantId);
  }

  /**
   * Disconnect Bitbucket integration
   */
  @Post('disconnect')
  @ApiOperation({ 
    summary: 'Disconnect Bitbucket integration',
    description: 'Removes stored credentials. Note: Bitbucket tokens expire automatically.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Bitbucket integration disconnected successfully' })
  async disconnect(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    await this.bitbucketOAuthService.disconnectIntegration(userId, tenantId);

    return {
      success: true,
      message: 'Bitbucket integration disconnected successfully',
      note: 'Tokens expire automatically. User can manually revoke access at https://bitbucket.org/account/settings/app-authorizations/',
    };
  }

  /**
   * Setup webhook for a repository
   */
  @Post('webhook/setup')
  @ApiOperation({ 
    summary: 'Setup Bitbucket webhook for a repository',
    description: 'Automatically creates a webhook in the user\'s Bitbucket repository using their access token'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['workspace', 'repoSlug'],
      properties: {
        workspace: { type: 'string', example: 'my-workspace', description: 'Workspace slug' },
        repoSlug: { type: 'string', example: 'my-repo', description: 'Repository slug' },
        events: { 
          type: 'array', 
          items: { type: 'string' },
          example: ['repo:push', 'pullrequest:created', 'pullrequest:updated', 'issue:created'],
          description: 'Bitbucket events to subscribe to'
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
        webhookUuid: { type: 'string' },
        webhookUrl: { type: 'string' },
        note: { type: 'string' }
      }
    }
  })
  async setupWebhook(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body('workspace') workspace: string,
    @Body('repoSlug') repoSlug: string,
    @Body('events') events?: string[],
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug) {
      throw new BadRequestException('Missing workspace or repository slug');
    }

    const result = await this.bitbucketOAuthService.setupWebhook(
      userId,
      tenantId,
      workspace,
      repoSlug,
      events,
    );

    return result;
  }

  /**
   * List user's repositories
   */
  @Get('repositories')
  @ApiOperation({ 
    summary: 'List user\'s Bitbucket repositories',
    description: 'Fetches repositories the user has access to using their access token'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'pagelen', required: false, type: Number, example: 30 })
  @ApiResponse({ 
    status: 200,
    description: 'List of repositories with pagination',
    schema: {
      type: 'object',
      properties: {
        repositories: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              uuid: { type: 'string' },
              name: { type: 'string' },
              slug: { type: 'string' },
              full_name: { type: 'string' },
              is_private: { type: 'boolean' },
              html_url: { type: 'string' },
              description: { type: 'string' }
            }
          }
        },
        page: { type: 'number' },
        size: { type: 'number' },
        next: { type: 'string' }
      }
    }
  })
  async listRepositories(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Query('page') page?: number,
    @Query('pagelen') pageLen?: number,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    return this.bitbucketOAuthService.listRepositories(
      userId,
      tenantId,
      page || 1,
      pageLen || 30,
    );
  }

  /**
   * List user's workspaces
   */
  @Get('workspaces')
  @ApiOperation({ 
    summary: 'List user\'s Bitbucket workspaces',
    description: 'Fetches workspaces the user has access to'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ 
    status: 200,
    description: 'List of workspaces',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          uuid: { type: 'string' },
          slug: { type: 'string' },
          name: { type: 'string' },
          is_private: { type: 'boolean' }
        }
      }
    }
  })
  async listWorkspaces(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    return this.bitbucketOAuthService.listWorkspaces(userId, tenantId);
  }
}
