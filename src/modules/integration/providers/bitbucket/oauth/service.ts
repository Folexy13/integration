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
export class BitbucketOAuthService {
  private readonly logger = new Logger(BitbucketOAuthService.name);
  private readonly bitbucketClientId: string;
  private readonly bitbucketClientSecret: string;
  private readonly callbackUrl: string;
  private readonly encryptionKey: Buffer;

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly configService: ConfigService,
    private readonly securityService: SecurityService,
  ) {
    this.bitbucketClientId = this.configService.get<string>('BITBUCKET_OAUTH_CLIENT_ID', '');
    this.bitbucketClientSecret = this.configService.get<string>('BITBUCKET_OAUTH_CLIENT_SECRET', '');
    this.callbackUrl = this.configService.get<string>('BITBUCKET_OAUTH_CALLBACK_URL', 'http://localhost:7000/integrations/bitbucket/callback');
    
    const encKey = this.configService.get<string>('ENCRYPTION_KEY') || 'default-key-change-in-production!!';
    this.encryptionKey = Buffer.from(encKey, 'utf8').subarray(0, 32); // Ensure 32 bytes for AES-256
  }

  /**
   * Generate Bitbucket OAuth authorization URL
   */
  async generateAuthUrl(
    userId: string,
    tenantId: string,
    scopes: string[] = ['repository', 'repository:write', 'webhook', 'account', 'pipeline', 'pipeline:variable'],
    redirectUrl?: string,
  ): Promise<{ authUrl: string; state: string }> {
    if (!this.bitbucketClientId) {
      throw new BadRequestException('Bitbucket OAuth is not configured. Please contact administrator.');
    }

    // Create encrypted state with user context
    const state = this.encryptState({
      userId,
      tenantId,
      timestamp: Date.now(),
      redirectUrl,
    });

    const params = new URLSearchParams({
      client_id: this.bitbucketClientId,
      response_type: 'code',
      state,
    });

    // Bitbucket uses space-separated scopes
    if (scopes.length > 0) {
      params.append('scope', scopes.join(' '));
    }

    const authUrl = `https://bitbucket.org/site/oauth2/authorize?${params.toString()}`;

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
        'https://bitbucket.org/site/oauth2/access_token',
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
        }).toString(),
        {
          auth: {
            username: this.bitbucketClientId,
            password: this.bitbucketClientSecret,
          },
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );

      const { access_token, refresh_token, expires_in, scopes, token_type } = tokenResponse.data;

      if (!access_token) {
        throw new UnauthorizedException('Failed to obtain access token from Bitbucket');
      }

      // Get Bitbucket user info
      const userResponse = await axios.get('https://api.bitbucket.org/2.0/user', {
        headers: {
          Authorization: `Bearer ${access_token}`,
          Accept: 'application/json',
        },
      });

      const bitbucketUser = userResponse.data;

      // Get user's email (separate endpoint)
      let userEmail = null;
      try {
        const emailResponse = await axios.get('https://api.bitbucket.org/2.0/user/emails', {
          headers: {
            Authorization: `Bearer ${access_token}`,
            Accept: 'application/json',
          },
        });
        const primaryEmail = emailResponse.data.values?.find((email: any) => email.is_primary);
        userEmail = primaryEmail?.email || emailResponse.data.values?.[0]?.email;
      } catch (error) {
        this.logger.warn('Failed to fetch user email from Bitbucket', error);
      }

      // Encrypt the access token and refresh token
      const encryptedToken = await this.securityService.encryptForTenant(
        access_token,
        tenantId,
      );

      const encryptedRefreshToken = refresh_token
        ? await this.securityService.encryptForTenant(refresh_token, tenantId)
        : null;

      // Generate a unique webhook secret for this integration
      const webhookSecret = crypto.randomBytes(32).toString('hex');
      const encryptedWebhookSecret = await this.securityService.encryptForTenant(
        webhookSecret,
        tenantId,
      );

      // Store or update integration in database
      const integrationId = uuidv4();
      const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/bitbucket/${tenantId}`;

      const integration = await this.integrationModel.findOneAndUpdate(
        { tenantId, type: 'bitbucket', 'metadata.userId': userId },
        {
          id: integrationId,
          tenantId,
          name: `Bitbucket - ${bitbucketUser.username}`,
          type: 'bitbucket',
          config: {
            apiUrl: 'https://api.bitbucket.org/2.0',
            webhookUrl,
            credentials: encryptedToken,
            options: {
              webhookSecret: encryptedWebhookSecret,
              refreshToken: encryptedRefreshToken,
              scopes: scopes?.split(' ') || [],
              expiresIn: expires_in,
              tokenExpiresAt: new Date(Date.now() + (expires_in * 1000)),
            },
          },
          enabledEvents: [
            'repo:push', 
            'pullrequest:created', 
            'pullrequest:updated', 
            'pullrequest:fulfilled',
            'pullrequest:rejected',
            'pullrequest:comment_created',
            'issue:created', 
            'issue:updated',
            'pipeline:started',
            'pipeline:in_progress',
            'pipeline:successful',
            'pipeline:failed',
            'pipeline:stopped',
            'pipeline:error',
            'pipeline:step_started',
            'pipeline:step_completed',
            'pipeline:step_failed',
            'repo:commit_status_created',
            'repo:commit_status_updated',
          ],
          active: true,
          metadata: {
            userId,
            bitbucketUserId: bitbucketUser.uuid,
            bitbucketUsername: bitbucketUser.username,
            bitbucketEmail: userEmail,
            bitbucketDisplayName: bitbucketUser.display_name,
            bitbucketAvatarUrl: bitbucketUser.links?.avatar?.href,
            connectedAt: new Date(),
            tokenType: token_type,
            webhookSecret, // Store unencrypted for webhook verification
          },
          lastSyncAt: new Date(),
        },
        { upsert: true, new: true },
      );

      this.logger.log(`Bitbucket integration created/updated for user ${userId} in tenant ${tenantId} - Bitbucket user: ${bitbucketUser.username}`);

      return {
        success: true,
        integrationId: integration.id,
        bitbucketUsername: bitbucketUser.username,
        bitbucketUserId: bitbucketUser.uuid,
        webhookUrl,
        webhookSecret,
        redirectUrl,
      };
    } catch (error) {
      this.logger.error('Bitbucket OAuth callback failed', error);
      
      if (axios.isAxiosError(error)) {
        throw new UnauthorizedException(
          `Bitbucket API error: ${error.response?.data?.error_description || error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get user's Bitbucket connection status
   */
  async getConnectionStatus(userId: string, tenantId: string) {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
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
      username: integration.metadata.bitbucketUsername,
      email: integration.metadata.bitbucketEmail,
      displayName: integration.metadata.bitbucketDisplayName,
      avatarUrl: integration.metadata.bitbucketAvatarUrl,
      scopes: integration.config.options?.scopes || [],
      connectedAt: integration.metadata.connectedAt,
      webhookUrl: integration.config.webhookUrl,
      tokenExpiresAt: integration.config.options?.tokenExpiresAt,
    };
  }

  /**
   * Disconnect Bitbucket integration
   */
  async disconnectIntegration(userId: string, tenantId: string): Promise<void> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    // Bitbucket doesn't provide a token revocation endpoint in OAuth 2.0
    // Tokens expire naturally based on expires_in (typically 1-2 hours)
    // User can manually revoke access from Bitbucket settings
    
    this.logger.log(`Note: Bitbucket OAuth tokens expire automatically. User can revoke access manually at https://bitbucket.org/account/settings/app-authorizations/`);

    // Deactivate integration locally
    integration.active = false;
    await integration.save();

    this.logger.log(`Disconnected Bitbucket integration for user ${userId} in tenant ${tenantId}`);
  }

  /**
   * Get user's access token (decrypted) for API calls
   * Automatically refreshes if expired
   */
  async getUserAccessToken(userId: string, tenantId: string): Promise<string> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('Bitbucket integration not found for user');
    }

    // Check if token is expired
    const tokenExpiresAt = integration.config.options?.tokenExpiresAt;
    const isExpired = tokenExpiresAt && new Date(tokenExpiresAt) <= new Date();

    if (isExpired) {
      // Refresh the token
      this.logger.log(`Access token expired for user ${userId}, refreshing...`);
      return this.refreshAccessToken(userId, tenantId, integration);
    }

    const decryptedData = await this.securityService.decryptForTenant(
      integration.config.credentials as string,
    );

    return decryptedData.data;
  }

  /**
   * Refresh access token using refresh token
   */
  private async refreshAccessToken(
    userId: string,
    tenantId: string,
    integration: IntegrationDocument,
  ): Promise<string> {
    const encryptedRefreshToken = integration.config.options?.refreshToken;

    if (!encryptedRefreshToken) {
      throw new UnauthorizedException('No refresh token available. Please reconnect Bitbucket integration.');
    }

    try {
      const decryptedRefreshToken = await this.securityService.decryptForTenant(
        encryptedRefreshToken as string,
      );

      // Exchange refresh token for new access token
      const tokenResponse = await axios.post(
        'https://bitbucket.org/site/oauth2/access_token',
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: decryptedRefreshToken.data,
        }).toString(),
        {
          auth: {
            username: this.bitbucketClientId,
            password: this.bitbucketClientSecret,
          },
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );

      const { access_token, refresh_token, expires_in } = tokenResponse.data;

      // Encrypt new tokens
      const encryptedToken = await this.securityService.encryptForTenant(
        access_token,
        tenantId,
      );

      const newEncryptedRefreshToken = refresh_token
        ? await this.securityService.encryptForTenant(refresh_token, tenantId)
        : encryptedRefreshToken;

      // Update integration with new tokens
      await this.integrationModel.updateOne(
        { _id: integration._id },
        {
          'config.credentials': encryptedToken,
          'config.options.refreshToken': newEncryptedRefreshToken,
          'config.options.expiresIn': expires_in,
          'config.options.tokenExpiresAt': new Date(Date.now() + (expires_in * 1000)),
        },
      );

      this.logger.log(`Refreshed access token for user ${userId} in tenant ${tenantId}`);

      return access_token;
    } catch (error) {
      this.logger.error('Failed to refresh Bitbucket access token', error);
      throw new UnauthorizedException('Failed to refresh access token. Please reconnect Bitbucket integration.');
    }
  }

  /**
   * Setup webhook for a repository using user's access token
   */
  async setupWebhook(
    userId: string,
    tenantId: string,
    workspace: string,
    repoSlug: string,
    events: string[] = ['repo:push', 'pullrequest:created', 'pullrequest:updated', 'issue:created'],
  ) {
    // Get user's access token
    const accessToken = await this.getUserAccessToken(userId, tenantId);

    // Get the integration to get webhook secret
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found for this user');
    }

    const webhookSecret = integration.metadata.webhookSecret;
    const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/bitbucket/${tenantId}`;

    try {
      // Create webhook using Bitbucket API
      const response = await axios.post(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/hooks`,
        {
          description: 'Integration Platform Webhook',
          url: webhookUrl,
          active: true,
          events,
          // Bitbucket doesn't support webhook secrets natively in the API
          // Secret verification must be done via custom header or query parameter
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        },
      );

      this.logger.log(`Created webhook for ${workspace}/${repoSlug} - webhook UUID: ${response.data.uuid}`);

      // Update integration metadata with webhook info
      await this.integrationModel.updateOne(
        { _id: integration._id },
        {
          $push: {
            'metadata.repositories': {
              workspace,
              repoSlug,
              webhookUuid: response.data.uuid,
              events,
              createdAt: new Date(),
            },
          },
        },
      );

      return {
        success: true,
        webhookUuid: response.data.uuid,
        webhookUrl,
        events,
        repository: `${workspace}/${repoSlug}`,
        note: 'Bitbucket webhooks do not support secret signing. Implement IP whitelisting or custom verification.',
      };
    } catch (error) {
      this.logger.error(`Failed to create webhook for ${workspace}/${repoSlug}`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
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
    pageLen: number = 30,
  ) {
    const accessToken = await this.getUserAccessToken(userId, tenantId);

    try {
      const response = await axios.get('https://api.bitbucket.org/2.0/repositories', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        params: {
          role: 'member', // Only repos where user is a member
          page,
          pagelen: pageLen,
          sort: '-updated_on',
        },
      });

      return {
        repositories: response.data.values?.map((repo: any) => ({
          uuid: repo.uuid,
          name: repo.name,
          slug: repo.slug,
          full_name: repo.full_name,
          is_private: repo.is_private,
          html_url: repo.links?.html?.href,
          description: repo.description,
          workspace: {
            slug: repo.workspace?.slug,
            name: repo.workspace?.name,
          },
          owner: {
            username: repo.owner?.username,
            display_name: repo.owner?.display_name,
            uuid: repo.owner?.uuid,
          },
          created_on: repo.created_on,
          updated_on: repo.updated_on,
        })) || [],
        page: response.data.page,
        pagelen: response.data.pagelen,
        size: response.data.size,
        next: response.data.next,
      };
    } catch (error) {
      this.logger.error('Failed to fetch repositories', error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * List user's workspaces
   */
  async listWorkspaces(userId: string, tenantId: string) {
    const accessToken = await this.getUserAccessToken(userId, tenantId);

    try {
      const response = await axios.get('https://api.bitbucket.org/2.0/workspaces', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        params: {
          role: 'member',
        },
      });

      return response.data.values?.map((workspace: any) => ({
        uuid: workspace.uuid,
        slug: workspace.slug,
        name: workspace.name,
        is_private: workspace.is_private,
        links: workspace.links,
      })) || [];
    } catch (error) {
      this.logger.error('Failed to fetch workspaces', error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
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
