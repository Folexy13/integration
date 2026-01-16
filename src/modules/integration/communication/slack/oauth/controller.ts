import { Controller, Get, Post, Query, Headers, BadRequestException, Res, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery, ApiResponse, ApiHeader } from '@nestjs/swagger';
import { Response } from 'express';
import { SlackOAuthService } from './service';

@ApiTags('Slack OAuth')
@Controller('integrations/slack')
export class SlackOAuthController {
  private readonly logger = new Logger(SlackOAuthController.name);

  constructor(private readonly slackOAuthService: SlackOAuthService) {}

  /**
   * Initialize Slack OAuth flow
   */
  @Post('connect/init')
  @ApiOperation({ 
    summary: 'Initialize Slack OAuth flow',
    description: 'Generates Slack OAuth authorization URL. User should be redirected to this URL to authorize the app.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant ID' })
  @ApiHeader({ name: 'x-user-id', required: true, description: 'User ID' })
  @ApiResponse({ 
    status: 200, 
    description: 'OAuth URL generated successfully',
    schema: {
      example: {
        authUrl: 'https://slack.com/oauth/v2/authorize?client_id=...&state=...',
        state: 'encrypted_state_string',
      },
    },
  })
  async initiateConnection(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required in headers');
    }

    const result = await this.slackOAuthService.generateAuthUrl(userId, tenantId);

    this.logger.log(`Slack OAuth initiated for user ${userId} in tenant ${tenantId}`);

    return result;
  }

  /**
   * Handle OAuth callback from Slack
   */
  @Get('callback')
  @ApiOperation({ 
    summary: 'OAuth callback endpoint',
    description: 'Handles the OAuth callback from Slack after user authorization. Exchanges authorization code for access tokens.',
  })
  @ApiQuery({ name: 'code', required: true, description: 'Authorization code from Slack' })
  @ApiQuery({ name: 'state', required: true, description: 'State parameter for CSRF protection' })
  @ApiResponse({ 
    status: 302, 
    description: 'Redirects to frontend with connection status',
  })
  async handleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    // Handle OAuth errors
    if (error) {
      this.logger.error(`Slack OAuth error: ${error}`);
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      return res.redirect(`${frontendUrl}/integrations/slack?error=${encodeURIComponent(error)}`);
    }

    if (!code || !state) {
      throw new BadRequestException('Missing code or state parameter');
    }

    try {
      const result = await this.slackOAuthService.handleCallback(code, state);

      // Redirect to frontend with success
      const redirectUrl = result.redirectUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
      const successUrl = `${redirectUrl}/integrations/slack?success=true&team=${encodeURIComponent(result.teamName)}`;
      
      this.logger.log(`Slack OAuth completed for team ${result.teamName}`);
      
      return res.redirect(successUrl);
    } catch (error) {
      this.logger.error('Slack OAuth callback failed', error);
      
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const errorMessage = error.message || 'OAuth failed';
      return res.redirect(`${frontendUrl}/integrations/slack?error=${encodeURIComponent(errorMessage)}`);
    }
  }

  /**
   * Get Slack connection status
   */
  @Get('status')
  @ApiOperation({ 
    summary: 'Get Slack connection status',
    description: 'Checks if user has connected their Slack workspace and returns connection details.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant ID' })
  @ApiHeader({ name: 'x-user-id', required: true, description: 'User ID' })
  @ApiResponse({ 
    status: 200, 
    description: 'Connection status retrieved successfully',
    schema: {
      example: {
        connected: true,
        integrationId: '123e4567-e89b-12d3-a456-426614174000',
        teamId: 'T01234567',
        teamName: 'My Workspace',
        botUserId: 'U01234567',
        slackUserId: 'U98765432',
        connectedAt: '2024-01-01T00:00:00.000Z',
      },
    },
  })
  async getConnectionStatus(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required in headers');
    }

    return this.slackOAuthService.getConnectionStatus(userId, tenantId);
  }

  /**
   * Disconnect Slack integration
   */
  @Post('disconnect')
  @ApiOperation({ 
    summary: 'Disconnect Slack workspace',
    description: 'Disconnects the Slack workspace integration. User will need to re-authorize to use Slack features again.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant ID' })
  @ApiHeader({ name: 'x-user-id', required: true, description: 'User ID' })
  @ApiResponse({ 
    status: 200, 
    description: 'Slack workspace disconnected successfully',
    schema: {
      example: {
        success: true,
        message: 'Slack integration disconnected successfully',
      },
    },
  })
  async disconnect(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required in headers');
    }

    return this.slackOAuthService.disconnect(userId, tenantId);
  }
}
