import { Injectable, Logger, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'node:crypto';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { SecurityService } from '@/modules/security/security.service';

interface OAuthState {
  userId: string;
  tenantId: string;
  timestamp: number;
  redirectUrl?: string;
}

@Injectable()
export class GitHubOAuthService {
  private readonly logger = new Logger(GitHubOAuthService.name);
  private readonly githubClientId: string;
  private readonly githubClientSecret: string;
  private readonly callbackUrl: string;
  private readonly encryptionKey: Buffer;

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly configService: ConfigService,
    private readonly securityService: SecurityService,
  ) {
    // These are NOT stored in env - they'll be configured per tenant/app in the database
    // For now, using fallback env vars for the OAuth app credentials
    this.githubClientId = this.configService.get<string>('GITHUB_OAUTH_CLIENT_ID', '');
    this.githubClientSecret = this.configService.get<string>('GITHUB_OAUTH_CLIENT_SECRET', '');
    this.callbackUrl = this.configService.get<string>('GITHUB_OAUTH_CALLBACK_URL', 'http://localhost:7000/integrations/github/callback');
    
    const encKey = this.configService.get<string>('ENCRYPTION_KEY') || 'default-key-change-in-production!!';
    this.encryptionKey = Buffer.from(encKey, 'utf8').subarray(0, 32); // Ensure 32 bytes for AES-256
  }

  /**
   * Generate GitHub OAuth authorization URL
   */
  async generateAuthUrl(
    userId: string,
    tenantId: string,
    scopes: string[] = ['repo', 'read:user', 'read:org', 'admin:repo_hook'],
    redirectUrl?: string,
  ): Promise<{ authUrl: string; state: string }> {
    if (!this.githubClientId) {
      throw new BadRequestException('GitHub OAuth is not configured. Please contact administrator.');
    }

    // Create encrypted state with user context
    const state = this.encryptState({
      userId,
      tenantId,
      timestamp: Date.now(),
      redirectUrl,
    });

    const params = new URLSearchParams({
      client_id: this.githubClientId,
      redirect_uri: this.callbackUrl,
      scope: scopes.join(' '),
      state,
      allow_signup: 'true',
    });

    const authUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;

    this.logger.log(`Generated OAuth URL for user ${userId} in tenant ${tenantId}`);

    return { authUrl, state };
  }

  /**
   * Handle OAuth callback - exchange code for access token
   */
  async handleCallback(code: string, state: string) {
    // Decrypt and validate state
    const stateData = this.decryptState(state);
    const { userId, tenantId, timestamp, redirectUrl } = stateData;

    // Check state is not too old (10 minutes)
    if (Date.now() - timestamp > 600000) {
      throw new UnauthorizedException('OAuth state expired. Please try again.');
    }

    try {
      // Exchange code for access token
      const tokenResponse = await axios.post(
        'https://github.com/login/oauth/access_token',
        {
          client_id: this.githubClientId,
          client_secret: this.githubClientSecret,
          code,
          redirect_uri: this.callbackUrl,
        },
        {
          headers: { 
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      const { access_token, scope, token_type } = tokenResponse.data;

      if (!access_token) {
        throw new UnauthorizedException('Failed to obtain access token from GitHub');
      }

      // Get GitHub user info
      const userResponse = await axios.get('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${access_token}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      const githubUser = userResponse.data;

      // Encrypt the access token
      const encryptedToken = await this.securityService.encryptForTenant(
        access_token,
        tenantId,
      );

      // Generate a unique webhook secret for this integration
      const webhookSecret = crypto.randomBytes(32).toString('hex');
      const encryptedWebhookSecret = await this.securityService.encryptForTenant(
        webhookSecret,
        tenantId,
      );

      // Store or update integration in database
      const integrationId = uuidv4();
      const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/github/${tenantId}`;

      const integration = await this.integrationModel.findOneAndUpdate(
        { tenantId, type: 'github', 'metadata.userId': userId },
        {
          id: integrationId,
          tenantId,
          name: `GitHub - ${githubUser.login}`,
          type: 'github',
          config: {
            apiUrl: 'https://api.github.com',
            webhookUrl,
            credentials: encryptedToken, // Store encrypted token
            options: {
              webhookSecret: encryptedWebhookSecret,
              scopes: scope?.split(',') || scope?.split(' ') || [],
            },
          },
          enabledEvents: ['push', 'pull_request', 'issues', 'issue_comment', 'pull_request_review'],
          active: true,
          metadata: {
            userId,
            githubUserId: githubUser.id,
            githubUsername: githubUser.login,
            githubEmail: githubUser.email,
            githubName: githubUser.name,
            githubAvatarUrl: githubUser.avatar_url,
            connectedAt: new Date(),
            tokenType: token_type,
            webhookSecret, // Store unencrypted for webhook verification
          },
          lastSyncAt: new Date(),
        },
        { upsert: true, new: true },
      );

      this.logger.log(`GitHub integration created/updated for user ${userId} in tenant ${tenantId} - GitHub user: ${githubUser.login}`);

      return {
        success: true,
        integrationId: integration.id,
        githubUsername: githubUser.login,
        githubUserId: githubUser.id,
        webhookUrl,
        webhookSecret, // Return this so user can manually configure webhook if needed
        redirectUrl,
      };
    } catch (error) {
      this.logger.error('GitHub OAuth callback failed', error);
      
      if (axios.isAxiosError(error)) {
        throw new UnauthorizedException(
          `GitHub API error: ${error.response?.data?.error_description || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get user's GitHub connection status
   */
  async getConnectionStatus(userId: string, tenantId: string) {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'github',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      return {
        connected: false,
      };
    }

    return {
      connected: true,
      integrationId: integration.id,
      username: integration.metadata.githubUsername,
      email: integration.metadata.githubEmail,
      avatarUrl: integration.metadata.githubAvatarUrl,
      scopes: integration.config.options?.scopes || [],
      connectedAt: integration.metadata.connectedAt,
      webhookUrl: integration.config.webhookUrl,
    };
  }

  /**
   * Disconnect GitHub integration
   */
  async disconnectIntegration(userId: string, tenantId: string): Promise<void> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'github',
      'metadata.userId': userId,
    });

    if (!integration) {
      throw new BadRequestException('GitHub integration not found');
    }

    // Get decrypted access token
    const decryptedData = await this.securityService.decryptForTenant(
      integration.config.credentials as string,
    );
    const accessToken = decryptedData.data;

    // Revoke token on GitHub (optional - user can also revoke manually)
    try {
      await axios.delete(
        `https://api.github.com/applications/${this.githubClientId}/token`,
        {
          auth: {
            username: this.githubClientId,
            password: this.githubClientSecret,
          },
          data: { access_token: accessToken },
          headers: {
            Accept: 'application/vnd.github.v3+json',
          },
        },
      );
      this.logger.log(`Revoked GitHub token for user ${userId}`);
    } catch (error) {
      this.logger.warn(`Failed to revoke GitHub token: ${error.message}`);
      // Continue anyway - still deactivate locally
    }

    // Deactivate integration
    integration.active = false;
    await integration.save();

    this.logger.log(`Disconnected GitHub integration for user ${userId} in tenant ${tenantId}`);
  }

  /**
   * Get user's access token (decrypted) for API calls
   */
  async getUserAccessToken(userId: string, tenantId: string): Promise<string> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'github',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('GitHub integration not found for user');
    }

    const decryptedData = await this.securityService.decryptForTenant(
      integration.config.credentials as string,
    );

    return decryptedData.data;
  }

  /**
   * Setup webhook for a repository using user's access token
   */
  async setupWebhook(
    userId: string,
    tenantId: string,
    owner: string,
    repo: string,
    events: string[] = ['push', 'pull_request', 'issues'],
  ) {
    // Get user's access token
    const accessToken = await this.getUserAccessToken(userId, tenantId);

    // Get the integration to get webhook secret
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'github',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('GitHub integration not found for this user');
    }

    const webhookSecret = integration.metadata.webhookSecret;
    const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/github/${tenantId}`;

    try {
      // Create webhook using GitHub API
      const response = await axios.post(
        `https://api.github.com/repos/${owner}/${repo}/hooks`,
        {
          name: 'web',
          active: true,
          events,
          config: {
            url: webhookUrl,
            content_type: 'json',
            secret: webhookSecret,
            insecure_ssl: '0',
          },
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/vnd.github.v3+json',
          },
        },
      );

      this.logger.log(`Created webhook for ${owner}/${repo} - webhook ID: ${response.data.id}`);

      // Update integration metadata with webhook info
      await this.integrationModel.updateOne(
        { _id: integration._id },
        {
          $push: {
            'metadata.repositories': {
              owner,
              repo,
              webhookId: response.data.id,
              events,
              createdAt: new Date(),
            },
          },
        },
      );

      return {
        success: true,
        webhookId: response.data.id,
        webhookUrl,
        events,
        repository: `${owner}/${repo}`,
      };
    } catch (error) {
      this.logger.error(`Failed to create webhook for ${owner}/${repo}`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `GitHub API error: ${error.response?.data?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * List user's repositories
   */
  async listRepositories(
    userId: string,
    tenantId: string,
    page: number = 1,
    perPage: number = 30,
  ) {
    const accessToken = await this.getUserAccessToken(userId, tenantId);

    try {
      const response = await axios.get('https://api.github.com/user/repos', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
        params: {
          page,
          per_page: perPage,
          sort: 'updated',
          direction: 'desc',
        },
      });

      return response.data.map((repo: any) => ({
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
      this.logger.error('Failed to fetch repositories', error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `GitHub API error: ${error.response?.data?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Encrypt state parameter for CSRF protection
   */
  private encryptState(data: OAuthState): string {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', this.encryptionKey, iv);
    
    let encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    return `${iv.toString('hex')}:${encrypted}`;
  }

  /**
   * Decrypt state parameter
   */
  private decryptState(state: string): OAuthState {
    try {
      const [ivHex, encrypted] = state.split(':');
      const iv = Buffer.from(ivHex, 'hex');
      const decipher = crypto.createDecipheriv('aes-256-cbc', this.encryptionKey, iv);
      
      let decrypted = decipher.update(encrypted, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      
      return JSON.parse(decrypted);
    } catch (error) {
      throw new UnauthorizedException('Invalid or corrupted OAuth state');
    }
  }
}
