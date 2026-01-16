import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Headers,
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiTags, ApiOperation, ApiQuery, ApiResponse, ApiHeader, ApiBody, ApiParam } from '@nestjs/swagger';
import { GitHubAppService } from './service';

@ApiTags('GitHub App')
@Controller('integrations/github-app')
export class GitHubAppController {
  constructor(private readonly githubAppService: GitHubAppService) {}

  /**
   * Get GitHub App info and configuration status
   */
  @Get('info')
  @ApiOperation({
    summary: 'Get GitHub App information',
    description: 'Returns information about the configured GitHub App',
  })
  @ApiResponse({
    status: 200,
    description: 'GitHub App information',
    schema: {
      type: 'object',
      properties: {
        configured: { type: 'boolean' },
        id: { type: 'number' },
        slug: { type: 'string' },
        name: { type: 'string' },
        installations_count: { type: 'number' },
        html_url: { type: 'string' },
      },
    },
  })
  async getAppInfo() {
    if (!this.githubAppService.isConfigured()) {
      return {
        configured: false,
        message: 'GitHub App is not configured. Please set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.',
      };
    }

    const appInfo = await this.githubAppService.getAppInfo();
    return {
      configured: true,
      ...appInfo,
    };
  }

  /**
   * Get the installation URL for users to install the GitHub App
   */
  @Get('install')
  @ApiOperation({
    summary: 'Get GitHub App installation URL',
    description: 'Returns the URL where users can install the GitHub App on their account/organization',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiQuery({ name: 'redirect_url', required: false, description: 'URL to redirect to after installation' })
  @ApiResponse({
    status: 200,
    description: 'Installation URL',
    schema: {
      type: 'object',
      properties: {
        installUrl: { type: 'string' },
        state: { type: 'string' },
      },
    },
  })
  async getInstallUrl(
    @Headers('x-tenant-id') tenantId: string,
    @Query('redirect_url') redirectUrl?: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    if (!this.githubAppService.isConfigured()) {
      throw new BadRequestException('GitHub App is not configured');
    }

    // Create a state parameter that includes tenant info
    const state = Buffer.from(JSON.stringify({
      tenantId,
      redirectUrl,
      timestamp: Date.now(),
    })).toString('base64');

    const installUrl = this.githubAppService.getInstallationUrl(state);

    return {
      installUrl,
      state,
      message: 'Redirect user to installUrl to install the GitHub App',
    };
  }

  /**
   * Handle the callback after GitHub App installation
   */
  @Get('callback')
  @ApiOperation({
    summary: 'GitHub App installation callback',
    description: 'Handles the callback after a user installs the GitHub App',
  })
  @ApiQuery({ name: 'installation_id', required: true, description: 'GitHub installation ID' })
  @ApiQuery({ name: 'setup_action', required: false, description: 'Setup action (install, update, etc.)' })
  @ApiQuery({ name: 'state', required: false, description: 'State parameter from install URL' })
  async handleCallback(
    @Query('installation_id') installationId: string,
    @Query('setup_action') setupAction: string,
    @Query('state') state?: string,
  ) {
    if (!installationId) {
      throw new BadRequestException('Missing installation_id');
    }

    const installId = parseInt(installationId, 10);
    if (isNaN(installId)) {
      throw new BadRequestException('Invalid installation_id');
    }

    // Decode state if provided
    let tenantId: string | undefined;
    let redirectUrl: string | undefined;

    if (state) {
      try {
        const stateData = JSON.parse(Buffer.from(state, 'base64').toString('utf8'));
        tenantId = stateData.tenantId;
        redirectUrl = stateData.redirectUrl;

        // Check state is not too old (1 hour)
        if (Date.now() - stateData.timestamp > 3600000) {
          throw new BadRequestException('Installation state expired');
        }
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        // State parsing failed, continue without it
      }
    }

    // Get installation details
    const installation = await this.githubAppService.getInstallation(installId);

    // Store the installation if we have a tenant ID
    if (tenantId) {
      await this.githubAppService.storeInstallation(
        tenantId,
        installId,
        installation.account.login,
        installation.account.type,
      );
    }

    return {
      success: true,
      installationId: installId,
      account: installation.account.login,
      accountType: installation.account.type,
      repositorySelection: installation.repository_selection,
      setupAction,
      tenantId,
      redirectUrl,
      message: tenantId 
        ? 'GitHub App installed and linked to tenant' 
        : 'GitHub App installed. Use /claim endpoint to link to a tenant.',
    };
  }

  /**
   * Claim an existing installation for a tenant
   */
  @Post('claim')
  @ApiOperation({
    summary: 'Claim a GitHub App installation for a tenant',
    description: 'Links an existing GitHub App installation to a tenant',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['installationId'],
      properties: {
        installationId: { type: 'number', description: 'GitHub installation ID' },
      },
    },
  })
  async claimInstallation(
    @Headers('x-tenant-id') tenantId: string,
    @Body('installationId') installationId: number,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    if (!installationId) {
      throw new BadRequestException('Missing installation ID');
    }

    // Get installation details
    const installation = await this.githubAppService.getInstallation(installationId);

    // Store the installation
    await this.githubAppService.storeInstallation(
      tenantId,
      installationId,
      installation.account.login,
      installation.account.type,
    );

    return {
      success: true,
      installationId,
      account: installation.account.login,
      accountType: installation.account.type,
      message: 'GitHub App installation linked to tenant',
    };
  }

  /**
   * Get the current installation status for a tenant
   */
  @Get('status')
  @ApiOperation({
    summary: 'Get GitHub App installation status for a tenant',
    description: 'Check if the tenant has a GitHub App installation configured',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  async getStatus(@Headers('x-tenant-id') tenantId: string) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    const installation = await this.githubAppService.getStoredInstallation(tenantId);

    if (!installation) {
      return {
        installed: false,
        message: 'No GitHub App installation found for this tenant',
      };
    }

    return {
      installed: true,
      installationId: installation.metadata.installationId,
      account: installation.metadata.accountLogin,
      accountType: installation.metadata.accountType,
      avatarUrl: installation.metadata.avatarUrl,
      repositorySelection: installation.config.options?.repositorySelection,
      permissions: installation.config.options?.permissions,
      installedAt: installation.metadata.installedAt,
      suspended: installation.metadata.suspended || false,
    };
  }

  /**
   * List all installations of the GitHub App
   */
  @Get('installations')
  @ApiOperation({
    summary: 'List all GitHub App installations',
    description: 'Returns all installations of the GitHub App (admin only)',
  })
  async listInstallations() {
    const installations = await this.githubAppService.getInstallations();

    return installations.map((inst) => ({
      id: inst.id,
      account: inst.account.login,
      accountType: inst.account.type,
      avatarUrl: inst.account.avatar_url,
      repositorySelection: inst.repository_selection,
      permissions: inst.permissions,
      events: inst.events,
      createdAt: inst.created_at,
      suspended: !!inst.suspended_at,
    }));
  }

  /**
   * Get repositories accessible by the installation
   */
  @Get('repositories')
  @ApiOperation({
    summary: 'List repositories accessible by the GitHub App installation',
    description: 'Returns repositories that the GitHub App has access to for the tenant',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'per_page', required: false, type: Number })
  async listRepositories(
    @Headers('x-tenant-id') tenantId: string,
    @Query('page') page?: number,
    @Query('per_page') perPage?: number,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    const installation = await this.githubAppService.getStoredInstallation(tenantId);

    if (!installation) {
      throw new NotFoundException('No GitHub App installation found for this tenant');
    }

    const repositories = await this.githubAppService.listInstallationRepositories(
      installation.metadata.installationId,
      page || 1,
      perPage || 30,
    );

    return repositories;
  }

  /**
   * Check repository access
   */
  @Post('repository/access')
  @ApiOperation({
    summary: 'Check repository access for the GitHub App installation',
    description: 'Verifies if the GitHub App has access to a specific repository',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['repositoryUrl'],
      properties: {
        repositoryUrl: { type: 'string', example: 'https://github.com/owner/repo' },
      },
    },
  })
  async checkRepositoryAccess(
    @Headers('x-tenant-id') tenantId: string,
    @Body('repositoryUrl') repositoryUrl: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    if (!repositoryUrl) {
      throw new BadRequestException('Missing repository URL');
    }

    // Parse repository URL
    const match = repositoryUrl.match(/github\.com[/:]([^/]+)\/([^/.]+)/);
    if (!match) {
      throw new BadRequestException('Invalid GitHub repository URL');
    }

    const [, owner, repo] = match;

    const installation = await this.githubAppService.getStoredInstallation(tenantId);

    if (!installation) {
      return {
        hasAccess: false,
        message: 'No GitHub App installation found for this tenant',
      };
    }

    const accessInfo = await this.githubAppService.checkRepositoryAccess(
      installation.metadata.installationId,
      owner,
      repo.replace('.git', ''),
    );

    return {
      hasAccess: accessInfo.hasAccess,
      permissions: accessInfo.permissions,
      canClone: accessInfo.hasAccess && (accessInfo.permissions?.pull || accessInfo.permissions?.contents === 'read'),
      canPush: accessInfo.hasAccess && (accessInfo.permissions?.push || accessInfo.permissions?.contents === 'write'),
      message: accessInfo.hasAccess ? 'Access verified' : 'Repository not accessible by this installation',
    };
  }

  /**
   * Get an access token for the installation
   * This is used by other services (like codefabric) to get a token for API calls
   */
  @Post('token')
  @ApiOperation({
    summary: 'Get an installation access token',
    description: 'Returns an access token for the GitHub App installation (service-to-service)',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiHeader({ name: 'x-service', required: true, description: 'Calling service name' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        repositories: { 
          type: 'array', 
          items: { type: 'string' },
          description: 'Optional: limit token to specific repositories',
        },
        permissions: {
          type: 'object',
          description: 'Optional: limit token permissions',
        },
      },
    },
  })
  async getAccessToken(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-service') service: string,
    @Body('repositories') repositories?: string[],
    @Body('permissions') permissions?: Record<string, string>,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    if (!service) {
      throw new UnauthorizedException('Missing service header');
    }

    const installation = await this.githubAppService.getStoredInstallation(tenantId);

    if (!installation) {
      throw new NotFoundException('No GitHub App installation found for this tenant');
    }

    const tokenData = await this.githubAppService.getInstallationAccessToken(
      installation.metadata.installationId,
      repositories,
      permissions,
    );

    return {
      accessToken: tokenData.token,
      tokenType: 'Bearer',
      expiresAt: tokenData.expires_at,
      permissions: tokenData.permissions,
      repositorySelection: tokenData.repository_selection,
    };
  }

  /**
   * Disconnect/remove the GitHub App installation for a tenant
   */
  @Post('disconnect')
  @ApiOperation({
    summary: 'Disconnect GitHub App installation',
    description: 'Removes the GitHub App installation link for a tenant (does not uninstall from GitHub)',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  async disconnect(@Headers('x-tenant-id') tenantId: string) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    const installation = await this.githubAppService.getStoredInstallation(tenantId);

    if (!installation) {
      throw new NotFoundException('No GitHub App installation found for this tenant');
    }

    // Deactivate the integration (don't delete, keep for audit)
    installation.active = false;
    installation.metadata.disconnectedAt = new Date();
    await installation.save();

    return {
      success: true,
      message: 'GitHub App installation disconnected from tenant. The app is still installed on GitHub - uninstall from GitHub settings if needed.',
    };
  }
}
