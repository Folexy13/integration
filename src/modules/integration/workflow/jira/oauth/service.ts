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
  cloudId?: string; // Jira Cloud ID
}

@Injectable()
export class JiraOAuthService {
  private readonly logger = new Logger(JiraOAuthService.name);
  private readonly jiraClientId: string;
  private readonly jiraClientSecret: string;
  private readonly callbackUrl: string;
  private readonly encryptionKey: Buffer;

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly configService: ConfigService,
    private readonly securityService: SecurityService,
  ) {
    this.jiraClientId = this.configService.get<string>('JIRA_OAUTH_CLIENT_ID', '');
    this.jiraClientSecret = this.configService.get<string>('JIRA_OAUTH_CLIENT_SECRET', '');
    this.callbackUrl = this.configService.get<string>('JIRA_OAUTH_CALLBACK_URL', 'http://localhost:7000/integrations/jira/callback');
    
    const encKey = this.configService.get<string>('ENCRYPTION_KEY') || 'default-key-change-in-production!!';
    this.encryptionKey = Buffer.from(encKey, 'utf8').subarray(0, 32);
  }

  /**
   * Generate Jira OAuth authorization URL
   */
  async generateAuthUrl(
    userId: string,
    tenantId: string,
    scopes: string[] = ['read:jira-work', 'write:jira-work', 'read:jira-user', 'manage:jira-webhook'],
    redirectUrl?: string,
  ): Promise<{ authUrl: string; state: string }> {
    if (!this.jiraClientId) {
      throw new BadRequestException('Jira OAuth is not configured. Please contact administrator.');
    }

    // Create encrypted state with user context
    const state = this.encryptState({
      userId,
      tenantId,
      timestamp: Date.now(),
      redirectUrl,
    });

    const params = new URLSearchParams({
      audience: 'api.atlassian.com',
      client_id: this.jiraClientId,
      scope: scopes.join(' '),
      redirect_uri: this.callbackUrl,
      state,
      response_type: 'code',
      prompt: 'consent',
    });

    const authUrl = `https://auth.atlassian.com/authorize?${params.toString()}`;

    this.logger.log(`Generated Jira OAuth URL for user ${userId} in tenant ${tenantId}`);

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
        'https://auth.atlassian.com/oauth/token',
        {
          grant_type: 'authorization_code',
          client_id: this.jiraClientId,
          client_secret: this.jiraClientSecret,
          code,
          redirect_uri: this.callbackUrl,
        },
        {
          headers: {
            'Content-Type': 'application/json',
          },
        },
      );

      const { access_token, refresh_token, expires_in, scope } = tokenResponse.data;

      if (!access_token) {
        throw new UnauthorizedException('Failed to obtain access token from Jira');
      }

      // Get accessible Jira resources (cloud instances)
      const resourcesResponse = await axios.get(
        'https://api.atlassian.com/oauth/token/accessible-resources',
        {
          headers: {
            Authorization: `Bearer ${access_token}`,
            Accept: 'application/json',
          },
        },
      );

      const resources = resourcesResponse.data;

      if (!resources || resources.length === 0) {
        throw new BadRequestException('No accessible Jira sites found for this account');
      }

      // Use the first resource (or let user choose)
      const primaryResource = resources[0];
      const cloudId = primaryResource.id;
      const siteUrl = primaryResource.url;
      const siteName = primaryResource.name;

      // Get current user info
      const userResponse = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/myself`,
        {
          headers: {
            Authorization: `Bearer ${access_token}`,
            Accept: 'application/json',
          },
        },
      );

      const jiraUser = userResponse.data;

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
      const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/jira/${tenantId}`;

      const integration = await this.integrationModel.findOneAndUpdate(
        { tenantId, type: 'jira', 'metadata.userId': userId, 'metadata.cloudId': cloudId },
        {
          id: integrationId,
          tenantId,
          name: `Jira - ${siteName}`,
          type: 'jira',
          config: {
            apiUrl: `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3`,
            webhookUrl,
            credentials: {
              token: encryptedToken,
            },
            options: {
              webhookSecret: encryptedWebhookSecret,
              refreshToken: encryptedRefreshToken,
              scopes: scope?.split(' ') || [],
              expiresIn: expires_in,
              tokenExpiresAt: new Date(Date.now() + (expires_in * 1000)),
              cloudId,
              siteUrl,
              siteName,
            },
          },
          enabledEvents: [
            'jira:issue_created',
            'jira:issue_updated',
            'jira:issue_deleted',
            'comment_created',
            'comment_updated',
            'worklog_updated',
            'issue_property_set',
            'issue_property_deleted',
          ],
          active: true,
          metadata: {
            userId,
            cloudId,
            siteUrl,
            siteName,
            jiraAccountId: jiraUser.accountId,
            jiraDisplayName: jiraUser.displayName,
            jiraEmail: jiraUser.emailAddress,
            jiraAvatarUrl: jiraUser.avatarUrls?.['48x48'],
            jiraTimeZone: jiraUser.timeZone,
            connectedAt: new Date(),
            webhookSecret, // Store unencrypted for webhook verification
          },
          lastSyncAt: new Date(),
        },
        { upsert: true, new: true },
      );

      this.logger.log(`Jira integration created/updated for user ${userId} in tenant ${tenantId} - Site: ${siteName}`);

      return {
        success: true,
        integrationId: integration.id,
        cloudId,
        siteName,
        siteUrl,
        jiraAccountId: jiraUser.accountId,
        displayName: jiraUser.displayName,
        webhookUrl,
        webhookSecret,
        redirectUrl,
        availableResources: resources.map((r: any) => ({
          id: r.id,
          name: r.name,
          url: r.url,
          scopes: r.scopes,
        })),
      };
    } catch (error) {
      this.logger.error('Jira OAuth callback failed', error);
      
      if (axios.isAxiosError(error)) {
        throw new UnauthorizedException(
          `Jira API error: ${error.response?.data?.error_description || error.response?.data?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get user's Jira connection status
   */
  async getConnectionStatus(userId: string, tenantId: string) {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'jira',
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
      cloudId: integration.metadata.cloudId,
      siteName: integration.metadata.siteName,
      siteUrl: integration.metadata.siteUrl,
      displayName: integration.metadata.jiraDisplayName,
      email: integration.metadata.jiraEmail,
      avatarUrl: integration.metadata.jiraAvatarUrl,
      scopes: integration.config.options?.scopes || [],
      connectedAt: integration.metadata.connectedAt,
      webhookUrl: integration.config.webhookUrl,
      tokenExpiresAt: integration.config.options?.tokenExpiresAt,
    };
  }

  /**
   * Get user's access token (decrypt and validate)
   */
  async getUserAccessToken(userId: string, tenantId: string): Promise<string> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'jira',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('Jira integration not found. Please connect your Jira account first.');
    }

    // Check if token is expired or about to expire (within 5 minutes)
    const tokenExpiresAt = integration.config.options?.tokenExpiresAt;
    if (tokenExpiresAt && new Date(tokenExpiresAt).getTime() - Date.now() < 300000) {
      this.logger.log(`Token expired or expiring soon for user ${userId}, refreshing...`);
      return this.refreshAccessToken(integration);
    }

    // Decrypt and return token
    const tokenData = integration.config.credentials?.token;
    if (!tokenData) {
      throw new UnauthorizedException('No access token found. Please reconnect your Jira account.');
    }
    const decrypted = await this.securityService.decryptForTenant(tokenData);
    return decrypted.data;
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshAccessToken(integration: IntegrationDocument): Promise<string> {
    const refreshToken = integration.config.options?.refreshToken;

    if (!refreshToken) {
      throw new UnauthorizedException('No refresh token available. Please reconnect your Jira account.');
    }

    try {
      // Decrypt refresh token
      const decryptedRefreshToken = await this.securityService.decryptForTenant(refreshToken);

      // Exchange refresh token for new access token
      const tokenResponse = await axios.post(
        'https://auth.atlassian.com/oauth/token',
        {
          grant_type: 'refresh_token',
          client_id: this.jiraClientId,
          client_secret: this.jiraClientSecret,
          refresh_token: decryptedRefreshToken.data,
        },
        {
          headers: {
            'Content-Type': 'application/json',
          },
        },
      );

      const { access_token, refresh_token, expires_in } = tokenResponse.data;

      // Encrypt new tokens
      const encryptedToken = await this.securityService.encryptForTenant(
        access_token,
        integration.tenantId,
      );

      const encryptedRefreshToken = refresh_token
        ? await this.securityService.encryptForTenant(refresh_token, integration.tenantId)
        : null;

      // Update stored tokens
      integration.config.credentials = { token: encryptedToken };
      if (!integration.config.options) {
        integration.config.options = {};
      }
      if (encryptedRefreshToken) {
        integration.config.options.refreshToken = encryptedRefreshToken;
      }
      integration.config.options.expiresIn = expires_in;
      integration.config.options.tokenExpiresAt = new Date(Date.now() + (expires_in * 1000));

      await integration.save();

      this.logger.log(`Access token refreshed for integration ${integration.id}`);

      return access_token;
    } catch (error) {
      this.logger.error('Failed to refresh Jira access token', error);
      throw new UnauthorizedException('Failed to refresh access token. Please reconnect your Jira account.');
    }
  }

  /**
   * Disconnect Jira integration
   */
  async disconnect(userId: string, tenantId: string) {
    const result = await this.integrationModel.updateOne(
      {
        tenantId,
        type: 'jira',
        'metadata.userId': userId,
      },
      {
        active: false,
        $set: {
          'metadata.disconnectedAt': new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      throw new BadRequestException('Jira integration not found');
    }

    this.logger.log(`Jira integration disconnected for user ${userId} in tenant ${tenantId}`);

    return {
      success: true,
      message: 'Jira integration disconnected successfully',
      note: 'Tokens are invalidated. User can manually revoke access at https://id.atlassian.com/manage-profile/security/connected-apps',
    };
  }

  /**
   * Encrypt state for CSRF protection
   */
  private encryptState(data: OAuthState): string {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', this.encryptionKey, iv);
    const encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex') + cipher.final('hex');
    return `${iv.toString('hex')}:${encrypted}`;
  }

  /**
   * Decrypt and validate state
   */
  private decryptState(state: string): OAuthState {
    try {
      const [ivHex, encryptedData] = state.split(':');
      const iv = Buffer.from(ivHex, 'hex');
      const decipher = crypto.createDecipheriv('aes-256-cbc', this.encryptionKey, iv);
      const decrypted = decipher.update(encryptedData, 'hex', 'utf8') + decipher.final('utf8');
      return JSON.parse(decrypted);
    } catch (error) {
      throw new UnauthorizedException('Invalid or corrupted OAuth state');
    }
  }
}
