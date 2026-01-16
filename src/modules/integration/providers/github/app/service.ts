import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { SecurityService } from '@/modules/security/security.service';

/**
 * GitHub App Installation represents an installation of the GitHub App
 * on a user's account or organization
 */
interface GitHubAppInstallation {
  id: number;
  account: {
    login: string;
    id: number;
    type: 'User' | 'Organization';
    avatar_url: string;
  };
  repository_selection: 'all' | 'selected';
  permissions: Record<string, string>;
  events: string[];
  created_at: string;
  updated_at: string;
  suspended_at?: string;
  suspended_by?: {
    login: string;
    id: number;
  };
}

/**
 * Installation Access Token response from GitHub
 */
interface InstallationAccessToken {
  token: string;
  expires_at: string;
  permissions: Record<string, string>;
  repository_selection: 'all' | 'selected';
  repositories?: Array<{
    id: number;
    name: string;
    full_name: string;
    private: boolean;
  }>;
}

/**
 * Cached installation token with expiry tracking
 */
interface CachedToken {
  token: string;
  expiresAt: Date;
  permissions: Record<string, string>;
}

@Injectable()
export class GitHubAppService {
  private readonly logger = new Logger(GitHubAppService.name);
  
  // GitHub App credentials
  private readonly appId: string;
  private readonly privateKey: string;
  private readonly webhookSecret: string;
  private readonly appSlug: string;
  
  // Token cache (in production, use Redis)
  private tokenCache: Map<string, CachedToken> = new Map();
  
  // JWT cache for app authentication
  private appJwtCache: { token: string; expiresAt: Date } | null = null;

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly configService: ConfigService,
    private readonly securityService: SecurityService,
  ) {
    this.appId = this.configService.get<string>('GITHUB_APP_ID', '');
    this.privateKey = this.configService.get<string>('GITHUB_APP_PRIVATE_KEY', '')
      .replace(/\\n/g, '\n'); // Handle escaped newlines in env vars
    this.webhookSecret = this.configService.get<string>('GITHUB_APP_WEBHOOK_SECRET', '');
    this.appSlug = this.configService.get<string>('GITHUB_APP_SLUG', 'hayrok');
    
    if (this.appId && this.privateKey) {
      this.logger.log(`GitHub App configured with App ID: ${this.appId}`);
    } else {
      this.logger.warn('GitHub App credentials not configured');
    }
  }

  /**
   * Check if GitHub App is configured
   */
  isConfigured(): boolean {
    return !!(this.appId && this.privateKey);
  }

  /**
   * Generate a JWT for authenticating as the GitHub App
   * JWTs are valid for 10 minutes max
   */
  private generateAppJwt(): string {
    // Check cache first
    if (this.appJwtCache && this.appJwtCache.expiresAt > new Date()) {
      return this.appJwtCache.token;
    }

    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iat: now - 60, // Issued 60 seconds ago to account for clock drift
      exp: now + 600, // Expires in 10 minutes
      iss: this.appId,
    };

    const token = jwt.sign(payload, this.privateKey, { algorithm: 'RS256' });
    
    // Cache the JWT
    this.appJwtCache = {
      token,
      expiresAt: new Date((now + 540) * 1000), // Cache for 9 minutes
    };

    return token;
  }

  /**
   * Get the GitHub App installation URL for a user/org to install the app
   */
  getInstallationUrl(state?: string): string {
    const baseUrl = `https://github.com/apps/${this.appSlug}/installations/new`;
    if (state) {
      return `${baseUrl}?state=${encodeURIComponent(state)}`;
    }
    return baseUrl;
  }

  /**
   * Get all installations of the GitHub App
   */
  async getInstallations(): Promise<GitHubAppInstallation[]> {
    if (!this.isConfigured()) {
      throw new BadRequestException('GitHub App is not configured');
    }

    const appJwt = this.generateAppJwt();

    try {
      const response = await axios.get('https://api.github.com/app/installations', {
        headers: {
          Authorization: `Bearer ${appJwt}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      return response.data;
    } catch (error) {
      this.logger.error('Failed to get GitHub App installations', error);
      throw new BadRequestException(`Failed to get installations: ${error.message}`);
    }
  }

  /**
   * Get a specific installation by ID
   */
  async getInstallation(installationId: number): Promise<GitHubAppInstallation> {
    if (!this.isConfigured()) {
      throw new BadRequestException('GitHub App is not configured');
    }

    const appJwt = this.generateAppJwt();

    try {
      const response = await axios.get(
        `https://api.github.com/app/installations/${installationId}`,
        {
          headers: {
            Authorization: `Bearer ${appJwt}`,
            Accept: 'application/vnd.github.v3+json',
          },
        },
      );

      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        throw new NotFoundException(`Installation ${installationId} not found`);
      }
      this.logger.error(`Failed to get installation ${installationId}`, error);
      throw new BadRequestException(`Failed to get installation: ${error.message}`);
    }
  }

  /**
   * Get an installation access token for a specific installation
   * This token can be used to make API calls on behalf of the installation
   */
  async getInstallationAccessToken(
    installationId: number,
    repositories?: string[],
    permissions?: Record<string, string>,
  ): Promise<InstallationAccessToken> {
    if (!this.isConfigured()) {
      throw new BadRequestException('GitHub App is not configured');
    }

    // Check cache first
    const cacheKey = `installation:${installationId}`;
    const cached = this.tokenCache.get(cacheKey);
    if (cached && cached.expiresAt > new Date(Date.now() + 60000)) {
      // Return cached token if it has more than 1 minute left
      return {
        token: cached.token,
        expires_at: cached.expiresAt.toISOString(),
        permissions: cached.permissions,
        repository_selection: 'all',
      };
    }

    const appJwt = this.generateAppJwt();

    try {
      const requestBody: any = {};
      if (repositories && repositories.length > 0) {
        requestBody.repositories = repositories;
      }
      if (permissions) {
        requestBody.permissions = permissions;
      }

      const response = await axios.post(
        `https://api.github.com/app/installations/${installationId}/access_tokens`,
        requestBody,
        {
          headers: {
            Authorization: `Bearer ${appJwt}`,
            Accept: 'application/vnd.github.v3+json',
          },
        },
      );

      const tokenData: InstallationAccessToken = response.data;

      // Cache the token
      this.tokenCache.set(cacheKey, {
        token: tokenData.token,
        expiresAt: new Date(tokenData.expires_at),
        permissions: tokenData.permissions,
      });

      this.logger.debug(`Generated installation access token for installation ${installationId}`);

      return tokenData;
    } catch (error) {
      this.logger.error(`Failed to get installation access token for ${installationId}`, error);
      throw new BadRequestException(`Failed to get installation access token: ${error.message}`);
    }
  }

  /**
   * Find installation for a specific repository
   */
  async findInstallationForRepository(owner: string, repo: string): Promise<number | null> {
    if (!this.isConfigured()) {
      throw new BadRequestException('GitHub App is not configured');
    }

    const appJwt = this.generateAppJwt();

    try {
      const response = await axios.get(
        `https://api.github.com/repos/${owner}/${repo}/installation`,
        {
          headers: {
            Authorization: `Bearer ${appJwt}`,
            Accept: 'application/vnd.github.v3+json',
          },
        },
      );

      return response.data.id;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return null; // App not installed on this repo
      }
      this.logger.error(`Failed to find installation for ${owner}/${repo}`, error);
      throw new BadRequestException(`Failed to find installation: ${error.message}`);
    }
  }

  /**
   * Store a GitHub App installation for a tenant
   */
  async storeInstallation(
    tenantId: string,
    installationId: number,
    accountLogin: string,
    accountType: 'User' | 'Organization',
  ): Promise<void> {
    const integrationId = uuidv4();
    const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/github-app/${tenantId}`;

    // Get installation details
    const installation = await this.getInstallation(installationId);

    await this.integrationModel.findOneAndUpdate(
      { tenantId, type: 'github-app', 'metadata.installationId': installationId },
      {
        id: integrationId,
        tenantId,
        name: `GitHub App - ${accountLogin}`,
        type: 'github-app',
        config: {
          apiUrl: 'https://api.github.com',
          webhookUrl,
          options: {
            installationId,
            repositorySelection: installation.repository_selection,
            permissions: installation.permissions,
            events: installation.events,
          },
        },
        enabledEvents: installation.events,
        active: true,
        metadata: {
          installationId,
          accountLogin,
          accountType,
          accountId: installation.account.id,
          avatarUrl: installation.account.avatar_url,
          installedAt: new Date(installation.created_at),
          updatedAt: new Date(installation.updated_at),
        },
        lastSyncAt: new Date(),
      },
      { upsert: true, new: true },
    );

    this.logger.log(`Stored GitHub App installation ${installationId} for tenant ${tenantId}`);
  }

  /**
   * Get stored installation for a tenant
   */
  async getStoredInstallation(tenantId: string): Promise<IntegrationDocument | null> {
    return this.integrationModel.findOne({
      tenantId,
      type: 'github-app',
      active: true,
    });
  }

  /**
   * Get installation access token for a tenant
   * This is the main method used by other services to get a token
   */
  async getAccessTokenForTenant(tenantId: string): Promise<string> {
    const installation = await this.getStoredInstallation(tenantId);
    
    if (!installation) {
      throw new NotFoundException(`No GitHub App installation found for tenant ${tenantId}`);
    }

    const installationId = installation.metadata.installationId;
    const tokenData = await this.getInstallationAccessToken(installationId);
    
    return tokenData.token;
  }

  /**
   * Get installation access token for a specific repository
   * Finds the installation that has access to the repo and returns a token
   */
  async getAccessTokenForRepository(owner: string, repo: string): Promise<string | null> {
    const installationId = await this.findInstallationForRepository(owner, repo);
    
    if (!installationId) {
      return null;
    }

    const tokenData = await this.getInstallationAccessToken(installationId, [repo]);
    return tokenData.token;
  }

  /**
   * List repositories accessible by an installation
   */
  async listInstallationRepositories(
    installationId: number,
    page: number = 1,
    perPage: number = 30,
  ): Promise<any[]> {
    const tokenData = await this.getInstallationAccessToken(installationId);

    try {
      const response = await axios.get('https://api.github.com/installation/repositories', {
        headers: {
          Authorization: `Bearer ${tokenData.token}`,
          Accept: 'application/vnd.github.v3+json',
        },
        params: {
          page,
          per_page: perPage,
        },
      });

      return response.data.repositories.map((repo: any) => ({
        id: repo.id,
        name: repo.name,
        full_name: repo.full_name,
        private: repo.private,
        html_url: repo.html_url,
        description: repo.description,
        owner: {
          login: repo.owner.login,
          avatar_url: repo.owner.avatar_url,
        },
        permissions: repo.permissions,
      }));
    } catch (error) {
      this.logger.error('Failed to list installation repositories', error);
      throw new BadRequestException(`Failed to list repositories: ${error.message}`);
    }
  }

  /**
   * Check repository access for an installation
   */
  async checkRepositoryAccess(
    installationId: number,
    owner: string,
    repo: string,
  ): Promise<{ hasAccess: boolean; permissions: Record<string, string> | null }> {
    try {
      const tokenData = await this.getInstallationAccessToken(installationId);

      const response = await axios.get(
        `https://api.github.com/repos/${owner}/${repo}`,
        {
          headers: {
            Authorization: `Bearer ${tokenData.token}`,
            Accept: 'application/vnd.github.v3+json',
          },
        },
      );

      return {
        hasAccess: true,
        permissions: response.data.permissions || null,
      };
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return { hasAccess: false, permissions: null };
      }
      throw error;
    }
  }

  /**
   * Handle installation webhook event
   */
  async handleInstallationEvent(
    action: string,
    installation: GitHubAppInstallation,
    sender: { login: string; id: number },
  ): Promise<void> {
    this.logger.log(`GitHub App installation event: ${action} for ${installation.account.login}`);

    switch (action) {
      case 'created':
        // New installation - we'll store it when the tenant claims it
        this.logger.log(`New installation ${installation.id} by ${installation.account.login}`);
        break;

      case 'deleted':
        // Installation removed - deactivate all related integrations
        await this.integrationModel.updateMany(
          { type: 'github-app', 'metadata.installationId': installation.id },
          { active: false, 'metadata.deletedAt': new Date(), 'metadata.deletedBy': sender.login },
        );
        this.logger.log(`Deactivated installation ${installation.id}`);
        break;

      case 'suspend':
        await this.integrationModel.updateMany(
          { type: 'github-app', 'metadata.installationId': installation.id },
          { 'metadata.suspended': true, 'metadata.suspendedAt': new Date() },
        );
        break;

      case 'unsuspend':
        await this.integrationModel.updateMany(
          { type: 'github-app', 'metadata.installationId': installation.id },
          { 'metadata.suspended': false, 'metadata.suspendedAt': null },
        );
        break;

      case 'new_permissions_accepted':
        // Update stored permissions
        await this.integrationModel.updateMany(
          { type: 'github-app', 'metadata.installationId': installation.id },
          { 
            'config.options.permissions': installation.permissions,
            'metadata.updatedAt': new Date(),
          },
        );
        break;
    }
  }

  /**
   * Handle installation_repositories webhook event
   * Fired when repositories are added/removed from an installation
   */
  async handleInstallationRepositoriesEvent(
    action: 'added' | 'removed',
    installationId: number,
    repositoriesAdded: Array<{ id: number; name: string; full_name: string }>,
    repositoriesRemoved: Array<{ id: number; name: string; full_name: string }>,
  ): Promise<void> {
    this.logger.log(
      `Installation ${installationId} repositories ${action}: ` +
      `added=${repositoriesAdded.length}, removed=${repositoriesRemoved.length}`,
    );

    // Invalidate token cache for this installation
    this.tokenCache.delete(`installation:${installationId}`);

    // Update the integration metadata
    await this.integrationModel.updateMany(
      { type: 'github-app', 'metadata.installationId': installationId },
      { 'metadata.repositoriesUpdatedAt': new Date() },
    );
  }

  /**
   * Verify webhook signature
   */
  verifyWebhookSignature(payload: string, signature: string): boolean {
    if (!this.webhookSecret) {
      this.logger.warn('Webhook secret not configured, skipping verification');
      return true;
    }

    const expectedSignature = 'sha256=' + 
      crypto.createHmac('sha256', this.webhookSecret)
        .update(payload)
        .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature),
    );
  }

  /**
   * Get GitHub App info
   */
  async getAppInfo(): Promise<any> {
    if (!this.isConfigured()) {
      throw new BadRequestException('GitHub App is not configured');
    }

    const appJwt = this.generateAppJwt();

    try {
      const response = await axios.get('https://api.github.com/app', {
        headers: {
          Authorization: `Bearer ${appJwt}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      return {
        id: response.data.id,
        slug: response.data.slug,
        name: response.data.name,
        description: response.data.description,
        owner: response.data.owner,
        permissions: response.data.permissions,
        events: response.data.events,
        installations_count: response.data.installations_count,
        html_url: response.data.html_url,
      };
    } catch (error) {
      this.logger.error('Failed to get GitHub App info', error);
      throw new BadRequestException(`Failed to get app info: ${error.message}`);
    }
  }
}
