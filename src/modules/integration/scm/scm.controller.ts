import {
  Controller,
  Get,
  Post,
  Body,
  Headers,
  BadRequestException,
  UnauthorizedException,
  Logger,
  Optional,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiHeader, ApiBody } from '@nestjs/swagger';
import { GitHubOAuthService } from '../providers/github/oauth/service';
import { BitbucketOAuthService } from '../providers/bitbucket/oauth/service';
import { GitHubAppService } from '../providers/github/app/service';

/**
 * SCM Controller for service-to-service SCM token and identity operations.
 * This controller is used by internal services like codefabric to:
 * - Get SCM access tokens for authenticated repository operations
 * - Verify repository access permissions
 * - Get SCM identity information
 * 
 * Supports both OAuth App and GitHub App authentication:
 * - OAuth App: User-based tokens (requires user to connect their account)
 * - GitHub App: Installation-based tokens (requires app to be installed on org/user)
 */
@ApiTags('SCM')
@Controller('scm')
export class SCMController {
  private readonly logger = new Logger(SCMController.name);

  constructor(
    private readonly githubOAuthService: GitHubOAuthService,
    private readonly bitbucketOAuthService: BitbucketOAuthService,
    @Optional() private readonly githubAppService?: GitHubAppService,
  ) {}

  /**
   * Get SCM access token for a user
   * This is a service-to-service endpoint for internal services like codefabric
   */
  @Post('token')
  @ApiOperation({
    summary: 'Get SCM access token for a user',
    description: 'Service-to-service endpoint to retrieve SCM access token for repository operations',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiHeader({ name: 'x-user-id', required: true, description: 'User identifier' })
  @ApiHeader({ name: 'x-service', required: true, description: 'Calling service name (e.g., codefabric)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['provider'],
      properties: {
        provider: {
          type: 'string',
          enum: ['github', 'github-app', 'gitlab', 'bitbucket'],
          description: 'SCM provider (use "github-app" for GitHub App installation tokens)',
        },
        repositoryUrl: {
          type: 'string',
          description: 'Optional: Repository URL for GitHub App to scope the token',
        },
        preferApp: {
          type: 'boolean',
          description: 'If true and GitHub App is installed, prefer App token over OAuth token',
          default: false,
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'SCM access token retrieved',
    schema: {
      type: 'object',
      properties: {
        accessToken: { type: 'string' },
        tokenType: { type: 'string', example: 'Bearer' },
        expiresAt: { type: 'string', format: 'date-time' },
        scopes: { type: 'array', items: { type: 'string' } },
        source: { type: 'string', enum: ['oauth', 'github-app'], description: 'Token source' },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'User not connected to SCM provider' })
  @ApiResponse({ status: 400, description: 'Invalid request' })
  async getSCMToken(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Headers('x-service') service: string,
    @Body('provider') provider: string,
    @Body('repositoryUrl') repositoryUrl?: string,
    @Body('preferApp') preferApp?: boolean,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    if (!service) {
      throw new BadRequestException('Missing service identifier');
    }

    if (!provider) {
      throw new BadRequestException('Missing provider');
    }

    this.logger.log(`SCM token request from ${service} for tenant ${tenantId}, provider: ${provider}, preferApp: ${preferApp}`);

    try {
      let accessToken: string;
      let tokenType = 'Bearer';
      let expiresAt: Date | null = null;
      let scopes: string[] = [];
      let source: 'oauth' | 'github-app' = 'oauth';

      switch (provider.toLowerCase()) {
        case 'github-app':
          // Explicitly request GitHub App token
          if (!this.githubAppService || !this.githubAppService.isConfigured()) {
            throw new BadRequestException('GitHub App is not configured');
          }
          
          const appToken = await this.getGitHubAppToken(tenantId, repositoryUrl);
          if (!appToken) {
            throw new UnauthorizedException('No GitHub App installation found for this tenant');
          }
          
          accessToken = appToken.token;
          expiresAt = appToken.expiresAt;
          source = 'github-app';
          break;

        case 'github':
          // Try GitHub App first if preferApp is true and app is configured
          if (preferApp && this.githubAppService?.isConfigured()) {
            const appTokenResult = await this.getGitHubAppToken(tenantId, repositoryUrl);
            if (appTokenResult) {
              accessToken = appTokenResult.token;
              expiresAt = appTokenResult.expiresAt;
              source = 'github-app';
              break;
            }
            // Fall through to OAuth if App token not available
          }
          
          // Use OAuth token (requires userId)
          if (!userId) {
            throw new BadRequestException('Missing user ID for OAuth token');
          }
          accessToken = await this.githubOAuthService.getUserAccessToken(userId, tenantId);
          const githubStatus = await this.githubOAuthService.getConnectionStatus(userId, tenantId);
          scopes = githubStatus.scopes || [];
          source = 'oauth';
          break;

        case 'bitbucket':
          if (!userId) {
            throw new BadRequestException('Missing user ID for Bitbucket OAuth token');
          }
          accessToken = await this.bitbucketOAuthService.getUserAccessToken(userId, tenantId);
          const bitbucketStatus = await this.bitbucketOAuthService.getConnectionStatus(userId, tenantId);
          scopes = bitbucketStatus.scopes || [];
          expiresAt = bitbucketStatus.tokenExpiresAt || null;
          source = 'oauth';
          break;

        case 'gitlab':
          // GitLab OAuth not yet implemented
          throw new BadRequestException('GitLab OAuth not yet implemented');

        default:
          throw new BadRequestException(`Unsupported provider: ${provider}`);
      }

      return {
        accessToken,
        tokenType,
        expiresAt,
        scopes,
        source,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(`Failed to get SCM token for tenant ${tenantId}`, error);
      throw new UnauthorizedException(`Failed to get token for ${provider}`);
    }
  }

  /**
   * Get GitHub App installation token for a tenant
   */
  private async getGitHubAppToken(
    tenantId: string,
    repositoryUrl?: string,
  ): Promise<{ token: string; expiresAt: Date } | null> {
    if (!this.githubAppService) {
      return null;
    }

    try {
      // If repository URL is provided, try to get a scoped token
      if (repositoryUrl) {
        const match = repositoryUrl.match(/github\.com[\/:]([^\/]+)\/([^\/\.]+)/);
        if (match) {
          const [, owner, repo] = match;
          const token = await this.githubAppService.getAccessTokenForRepository(owner, repo.replace('.git', ''));
          if (token) {
            // GitHub App tokens expire in 1 hour
            return {
              token,
              expiresAt: new Date(Date.now() + 3600000),
            };
          }
        }
      }

      // Get token for the tenant's installation
      const token = await this.githubAppService.getAccessTokenForTenant(tenantId);
      return {
        token,
        expiresAt: new Date(Date.now() + 3600000),
      };
    } catch (error) {
      this.logger.debug(`GitHub App token not available for tenant ${tenantId}: ${error.message}`);
      return null;
    }
  }

  /**
   * Get SCM identity for a user
   */
  @Get('identity')
  @ApiOperation({
    summary: 'Get SCM identity for a user',
    description: 'Get the SCM identity (username, email, etc.) for a connected user',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiHeader({ name: 'x-service', required: true })
  @ApiResponse({
    status: 200,
    description: 'SCM identities for the user',
    schema: {
      type: 'object',
      properties: {
        github: {
          type: 'object',
          properties: {
            connected: { type: 'boolean' },
            username: { type: 'string' },
            email: { type: 'string' },
            name: { type: 'string' },
            avatarUrl: { type: 'string' },
          },
        },
        bitbucket: {
          type: 'object',
          properties: {
            connected: { type: 'boolean' },
            username: { type: 'string' },
            email: { type: 'string' },
            displayName: { type: 'string' },
            avatarUrl: { type: 'string' },
          },
        },
      },
    },
  })
  async getSCMIdentity(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Headers('x-service') service: string,
  ) {
    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID');
    }

    if (!service) {
      throw new BadRequestException('Missing service identifier');
    }

    this.logger.log(`SCM identity request from ${service} for user ${userId || 'N/A'} in tenant ${tenantId}`);

    // Get OAuth status if userId is provided
    let githubStatus: any = { connected: false };
    let bitbucketStatus: any = { connected: false };
    
    if (userId) {
      [githubStatus, bitbucketStatus] = await Promise.all([
        this.githubOAuthService.getConnectionStatus(userId, tenantId),
        this.bitbucketOAuthService.getConnectionStatus(userId, tenantId),
      ]);
    }

    // Get GitHub App installation status
    let githubAppStatus: any = { installed: false };
    if (this.githubAppService?.isConfigured()) {
      const installation = await this.githubAppService.getStoredInstallation(tenantId);
      if (installation) {
        githubAppStatus = {
          installed: true,
          installationId: installation.metadata.installationId,
          account: installation.metadata.accountLogin,
          accountType: installation.metadata.accountType,
          avatarUrl: installation.metadata.avatarUrl,
          repositorySelection: installation.config.options?.repositorySelection,
          permissions: installation.config.options?.permissions,
          installedAt: installation.metadata.installedAt,
        };
      }
    }

    return {
      github: {
        connected: githubStatus.connected,
        username: githubStatus.username,
        email: githubStatus.email,
        name: githubStatus.username,
        avatarUrl: githubStatus.avatarUrl,
        scopes: githubStatus.scopes,
        connectedAt: githubStatus.connectedAt,
      },
      githubApp: githubAppStatus,
      bitbucket: {
        connected: bitbucketStatus.connected,
        username: bitbucketStatus.username,
        email: bitbucketStatus.email,
        displayName: bitbucketStatus.displayName || bitbucketStatus.username,
        avatarUrl: bitbucketStatus.avatarUrl,
        scopes: bitbucketStatus.scopes,
        connectedAt: bitbucketStatus.connectedAt,
      },
    };
  }

  /**
   * Check repository access for a user
   */
  @Post('repository/access')
  @ApiOperation({
    summary: 'Check repository access for a user',
    description: 'Verify if a user has access to a specific repository',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiHeader({ name: 'x-service', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['repositoryUrl'],
      properties: {
        repositoryUrl: {
          type: 'string',
          example: 'https://github.com/owner/repo',
          description: 'Repository URL to check access for',
        },
        provider: {
          type: 'string',
          enum: ['github', 'gitlab', 'bitbucket'],
          description: 'SCM provider (auto-detected from URL if not provided)',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Repository access information',
    schema: {
      type: 'object',
      properties: {
        hasAccess: { type: 'boolean' },
        accessLevel: { type: 'string', enum: ['none', 'read', 'write', 'admin'] },
        canClone: { type: 'boolean' },
        canPush: { type: 'boolean' },
        message: { type: 'string' },
      },
    },
  })
  async checkRepositoryAccess(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Headers('x-service') service: string,
    @Body('repositoryUrl') repositoryUrl: string,
    @Body('provider') provider?: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!service) {
      throw new BadRequestException('Missing service identifier');
    }

    if (!repositoryUrl) {
      throw new BadRequestException('Missing repository URL');
    }

    // Auto-detect provider from URL if not provided
    const detectedProvider = provider || this.detectProviderFromUrl(repositoryUrl);

    this.logger.log(`Repository access check from ${service} for user ${userId}, repo: ${repositoryUrl}`);

    try {
      let accessToken: string;

      switch (detectedProvider.toLowerCase()) {
        case 'github':
          accessToken = await this.githubOAuthService.getUserAccessToken(userId, tenantId);
          return await this.checkGitHubRepoAccess(accessToken, repositoryUrl);

        case 'bitbucket':
          accessToken = await this.bitbucketOAuthService.getUserAccessToken(userId, tenantId);
          return await this.checkBitbucketRepoAccess(accessToken, repositoryUrl);

        case 'gitlab':
          throw new BadRequestException('GitLab OAuth not yet implemented');

        default:
          throw new BadRequestException(`Unsupported provider: ${detectedProvider}`);
      }
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        return {
          hasAccess: false,
          accessLevel: 'none',
          canClone: false,
          canPush: false,
          message: `User not connected to ${detectedProvider}`,
        };
      }
      throw error;
    }
  }

  /**
   * Detect SCM provider from repository URL
   */
  private detectProviderFromUrl(url: string): string {
    if (url.includes('github.com')) {
      return 'github';
    }
    if (url.includes('gitlab.com')) {
      return 'gitlab';
    }
    if (url.includes('bitbucket.org')) {
      return 'bitbucket';
    }
    throw new BadRequestException('Could not detect SCM provider from URL');
  }

  /**
   * Check GitHub repository access
   */
  private async checkGitHubRepoAccess(accessToken: string, repositoryUrl: string) {
    const axios = require('axios');
    
    // Parse owner/repo from URL
    const match = repositoryUrl.match(/github\.com[\/:]([^\/]+)\/([^\/\.]+)/);
    if (!match) {
      throw new BadRequestException('Invalid GitHub repository URL');
    }
    const [, owner, repo] = match;

    try {
      const response = await axios.get(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      const permissions = response.data.permissions || {};
      
      return {
        hasAccess: true,
        accessLevel: permissions.admin ? 'admin' : permissions.push ? 'write' : 'read',
        canClone: true,
        canPush: permissions.push || false,
        message: 'Access verified',
      };
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return {
          hasAccess: false,
          accessLevel: 'none',
          canClone: false,
          canPush: false,
          message: 'Repository not found or no access',
        };
      }
      throw error;
    }
  }

  /**
   * Check Bitbucket repository access
   */
  private async checkBitbucketRepoAccess(accessToken: string, repositoryUrl: string) {
    const axios = require('axios');
    
    // Parse workspace/repo from URL
    const match = repositoryUrl.match(/bitbucket\.org[\/:]([^\/]+)\/([^\/\.]+)/);
    if (!match) {
      throw new BadRequestException('Invalid Bitbucket repository URL');
    }
    const [, workspace, repo] = match;

    try {
      const response = await axios.get(`https://api.bitbucket.org/2.0/repositories/${workspace}/${repo}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
      });

      // Bitbucket doesn't return permissions directly, check if we can access
      return {
        hasAccess: true,
        accessLevel: 'read', // Would need additional API calls to determine exact level
        canClone: true,
        canPush: true, // Assume write access if we can see the repo
        message: 'Access verified',
      };
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return {
          hasAccess: false,
          accessLevel: 'none',
          canClone: false,
          canPush: false,
          message: 'Repository not found or no access',
        };
      }
      throw error;
    }
  }
}