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
export class SlackOAuthService {
  private readonly logger = new Logger(SlackOAuthService.name);
  private readonly slackClientId: string;
  private readonly slackClientSecret: string;
  private readonly callbackUrl: string;
  private readonly encryptionKey: Buffer;

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly configService: ConfigService,
    private readonly securityService: SecurityService,
  ) {
    this.slackClientId = this.configService.get<string>('SLACK_OAUTH_CLIENT_ID', '');
    this.slackClientSecret = this.configService.get<string>('SLACK_OAUTH_CLIENT_SECRET', '');
    this.callbackUrl = this.configService.get<string>('SLACK_OAUTH_CALLBACK_URL', 'http://localhost:7000/integrations/slack/callback');
    
    const encKey = this.configService.get<string>('ENCRYPTION_KEY') || 'default-key-change-in-production!!';
    this.encryptionKey = Buffer.from(encKey, 'utf8').subarray(0, 32);
  }

  /**
   * Generate Slack OAuth authorization URL
   * 
   * Common Bot Token Scopes:
   * - channels:read: View basic information about public channels
   * - chat:write: Post messages in channels & conversations
   * - users:read: View people in a workspace
   * - team:read: View workspace name, description, and icon
   * - channels:history: View messages in public channels
   * - groups:history: View messages in private channels
   * - im:history: View messages in direct messages
   * - mpim:history: View messages in group direct messages
   */
  async generateAuthUrl(
    userId: string,
    tenantId: string,
    scopes: string[] = [
      'channels:read',
      'channels:write.invites',
      'chat:write',
      'users:read',
      'channels:history',
      'groups:history',
      'im:read',
      'im:history',
      'mpim:read',
      'mpim:history',
    ],
    redirectUrl?: string,
  ): Promise<{ authUrl: string; state: string }> {
    if (!this.slackClientId) {
      throw new BadRequestException('Slack OAuth is not configured. Please contact administrator.');
    }

    // Create encrypted state with user context
    const state = this.encryptState({
      userId,
      tenantId,
      timestamp: Date.now(),
      redirectUrl,
    });

    const params = new URLSearchParams({
      client_id: this.slackClientId,
      scope: scopes.join(','),
      redirect_uri: this.callbackUrl,
      state,
      user_scope: 'identity.basic,identity.email,identity.avatar',
    });

    const authUrl = `https://slack.com/oauth/v2/authorize?${params.toString()}`;

    this.logger.log(`Generated Slack OAuth URL for user ${userId} in tenant ${tenantId}`);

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
        'https://slack.com/api/oauth.v2.access',
        new URLSearchParams({
          client_id: this.slackClientId,
          client_secret: this.slackClientSecret,
          code,
          redirect_uri: this.callbackUrl,
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );

      const data = tokenResponse.data;

      if (!data.ok) {
        throw new UnauthorizedException(`Slack OAuth failed: ${data.error}`);
      }

      const { access_token, token_type, scope, bot_user_id, app_id, team, authed_user, incoming_webhook } = data;

      // Get team info
      const teamInfo = team || {};
      const teamId = teamInfo.id;
      const teamName = teamInfo.name;

      // Get authenticated user info
      const authedUserInfo = authed_user || {};
      const slackUserId = authedUserInfo.id;

      // Get bot token (for posting messages)
      const botToken = access_token;

      // Encrypt tokens
      const encryptedBotToken = await this.securityService.encryptForTenant(
        botToken,
        tenantId,
      );

      const encryptedUserToken = authedUserInfo.access_token
        ? await this.securityService.encryptForTenant(authedUserInfo.access_token, tenantId)
        : null;

      // Generate webhook secret for Slack events
      const webhookSecret = crypto.randomBytes(32).toString('hex');
      const encryptedWebhookSecret = await this.securityService.encryptForTenant(
        webhookSecret,
        tenantId,
      );

      // Store integration in database
      const integrationId = uuidv4();
      const webhookUrl = `${this.configService.get('PUBLIC_URL', 'http://localhost:7000')}/webhooks/slack/${tenantId}`;

      const integration = await this.integrationModel.findOneAndUpdate(
        { tenantId, type: 'slack', 'metadata.teamId': teamId, 'metadata.userId': userId },
        {
          id: integrationId,
          tenantId,
          name: `Slack - ${teamName}`,
          type: 'slack',
          config: {
            apiUrl: 'https://slack.com/api',
            webhookUrl,
            credentials: {
              token: encryptedBotToken,
            },
            options: {
              webhookSecret: encryptedWebhookSecret,
              userToken: encryptedUserToken,
              scopes: scope?.split(',') || [],
              tokenType: token_type,
              botUserId: bot_user_id,
              appId: app_id,
              teamId,
              teamName,
              incomingWebhook: incoming_webhook,
            },
          },
          enabledEvents: [
            'message.channels',
            'message.groups',
            'message.im',
            'message.mpim',
            'app_mention',
            'channel_created',
            'channel_deleted',
            'channel_rename',
            'member_joined_channel',
            'member_left_channel',
            'reaction_added',
            'reaction_removed',
            'team_join',
            'user_change',
          ],
          active: true,
          metadata: {
            userId,
            teamId,
            teamName,
            slackUserId,
            botUserId: bot_user_id,
            appId: app_id,
            connectedAt: new Date(),
            webhookSecret, // Store unencrypted for webhook verification
            incomingWebhookUrl: incoming_webhook?.url,
            incomingWebhookChannel: incoming_webhook?.channel,
            incomingWebhookChannelId: incoming_webhook?.channel_id,
            incomingWebhookConfigurationUrl: incoming_webhook?.configuration_url,
          },
          lastSyncAt: new Date(),
        },
        { upsert: true, new: true },
      );

      this.logger.log(`Slack integration created/updated for user ${userId} in tenant ${tenantId} - Team: ${teamName}`);

      return {
        success: true,
        integrationId: integration.id,
        teamId,
        teamName,
        botUserId: bot_user_id,
        slackUserId,
        webhookUrl,
        incomingWebhook: incoming_webhook,
        scopes: scope?.split(',') || [],
        redirectUrl,
      };
    } catch (error) {
      this.logger.error('Slack OAuth callback failed', error);
      
      if (axios.isAxiosError(error)) {
        throw new UnauthorizedException(
          `Slack API error: ${error.response?.data?.error || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get user's Slack connection status
   */
  async getConnectionStatus(userId: string, tenantId: string) {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'slack',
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
      teamId: integration.metadata.teamId,
      teamName: integration.metadata.teamName,
      botUserId: integration.metadata.botUserId,
      slackUserId: integration.metadata.slackUserId,
      scopes: integration.config.options?.scopes || [],
      connectedAt: integration.metadata.connectedAt,
      webhookUrl: integration.config.webhookUrl,
      incomingWebhook: {
        url: integration.metadata.incomingWebhookUrl,
        channel: integration.metadata.incomingWebhookChannel,
        channelId: integration.metadata.incomingWebhookChannelId,
      },
    };
  }

  /**
   * Get bot access token (decrypt and return)
   */
  async getBotAccessToken(userId: string, tenantId: string): Promise<string> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'slack',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('Slack integration not found. Please connect your Slack workspace first.');
    }

    const tokenData = integration.config.credentials?.token;
    if (!tokenData) {
      throw new UnauthorizedException('No bot token found. Please reconnect your Slack workspace.');
    }

    const decrypted = await this.securityService.decryptForTenant(tokenData);
    return decrypted.data;
  }

  /**
   * Get user access token (decrypt and return)
   */
  async getUserAccessToken(userId: string, tenantId: string): Promise<string | null> {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'slack',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('Slack integration not found. Please connect your Slack workspace first.');
    }

    const userToken = integration.config.options?.userToken;
    if (!userToken) {
      return null;
    }

    const decrypted = await this.securityService.decryptForTenant(userToken);
    return decrypted.data;
  }

  /**
   * Disconnect Slack integration
   */
  async disconnect(userId: string, tenantId: string) {
    const result = await this.integrationModel.updateOne(
      {
        tenantId,
        type: 'slack',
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
      throw new BadRequestException('Slack integration not found');
    }

    this.logger.log(`Slack integration disconnected for user ${userId} in tenant ${tenantId}`);

    return {
      success: true,
      message: 'Slack integration disconnected successfully',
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
