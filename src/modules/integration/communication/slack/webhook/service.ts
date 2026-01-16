import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'node:crypto';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { WebhookIngress, WebhookIngressDocument } from '@/modules/webhook/schemas/webhook-ingress.schema';
import { KafkaProducerService } from '@/modules/kafka/kafka-producer.service';
import { StorageService } from '@/modules/storage/storage.service';
import { AuditService } from '@/modules/audit/audit.service';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SlackWebhookService {
  private readonly logger = new Logger(SlackWebhookService.name);
  private readonly slackSigningSecret: string;

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    @InjectModel(WebhookIngress.name)
    private readonly webhookIngressModel: Model<WebhookIngressDocument>,
    private readonly kafkaProducerService: KafkaProducerService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
  ) {
    this.slackSigningSecret = this.configService.get<string>('SLACK_SIGNING_SECRET', '');
  }

  /**
   * Process incoming Slack webhook/event
   */
  async processWebhook(tenantId: string, headers: any, payload: any) {
    this.logger.log(`Processing Slack webhook for tenant ${tenantId}`);

    // Handle URL verification challenge
    if (payload.type === 'url_verification') {
      return {
        challenge: payload.challenge,
      };
    }

    // Verify webhook signature
    if (!this.verifySlackSignature(headers, JSON.stringify(payload))) {
      throw new UnauthorizedException('Invalid Slack webhook signature');
    }

    // Find integration by tenant and team
    const teamId = payload.team_id;
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'slack',
      'metadata.teamId': teamId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('No active Slack integration found for this tenant and team');
    }

    // Extract event type
    const eventType = payload.event?.type || payload.type;
    
    // Check if event type is enabled
    if (!integration.enabledEvents.includes(eventType)) {
      this.logger.warn(`Event type ${eventType} not enabled for integration ${integration.id}`);
      return {
        success: true,
        message: 'Event type not enabled',
      };
    }

    // Calculate payload hash
    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    // Store raw webhook in database
    const webhookIngress = await this.webhookIngressModel.create({
      id: `slack-${tenantId}-${Date.now()}`,
      tenantId,
      provider: 'slack',
      payload: {
        s3Key: '',
        size: JSON.stringify(payload).length,
        contentType: 'application/json',
      },
      signature: headers['x-slack-signature'],
      metadata: {
        integrationId: integration.id,
        eventType,
        teamId,
        eventId: payload.event_id,
        headers,
      },
      receivedAt: new Date(),
      correlationId: `slack-${tenantId}-${Date.now()}`,
      status: 'processing',
      payloadHash,
      retryCount: 0,
    });

    try {
      // Store raw payload in S3 for audit trail
      const s3Key = await this.storageService.storeWebhookPayload(
        tenantId,
        integration.id,
        webhookIngress.id,
        payload,
      );

      // Extract metadata
      const metadata = this.extractMetadata(payload, eventType);

      // Transform webhook payload
      const transformedPayload = this.transformWebhookPayload(payload, eventType, integration);

      // Publish to Kafka
      await this.kafkaProducerService.publishIntegrationEvent({
        tenantId,
        integrationId: integration.id,
        integrationType: 'slack',
        eventType,
        payload: transformedPayload,
        metadata,
      });

      // Update webhook status
      webhookIngress.status = 'processed';
      webhookIngress.processedAt = new Date();
      webhookIngress.payload.s3Key = s3Key;
      await webhookIngress.save();

      // Audit log
      await this.auditService.log({
        tenantId,
        action: 'slack.webhook.processed',
        resource: 'webhook',
        resourceId: webhookIngress.id,
        metadata: {
          integrationId: integration.id,
          eventType,
          ...metadata,
        },
      });

      this.logger.log(`Slack webhook ${webhookIngress.id} processed successfully`);

      return {
        success: true,
        webhookId: webhookIngress.id,
        eventType,
      };
    } catch (error) {
      this.logger.error('Failed to process Slack webhook', error);
      
      webhookIngress.status = 'failed';
      webhookIngress.error = error.message;
      await webhookIngress.save();

      throw error;
    }
  }

  /**
   * Extract metadata from webhook payload
   */
  private extractMetadata(payload: any, eventType: string): Record<string, any> {
    const metadata: Record<string, any> = {
      eventType,
      timestamp: payload.event_time || new Date().toISOString(),
      teamId: payload.team_id,
      eventId: payload.event_id,
    };

    const event = payload.event || {};

    // User info
    if (event.user) {
      metadata.userId = event.user;
    }

    // Channel info
    if (event.channel) {
      metadata.channelId = event.channel;
    }

    // Message info
    if (event.ts) {
      metadata.messageTs = event.ts;
    }

    if (event.text) {
      metadata.hasText = true;
    }

    // Reaction info
    if (event.reaction) {
      metadata.reaction = event.reaction;
    }

    return metadata;
  }

  /**
   * Transform webhook payload to standardized format
   */
  private transformWebhookPayload(payload: any, eventType: string, integration: IntegrationDocument) {
    const baseData = {
      eventType,
      timestamp: payload.event_time || new Date().toISOString(),
      eventId: payload.event_id,
      integration: {
        id: integration.id,
        name: integration.name,
        type: integration.type,
        teamId: integration.metadata.teamId,
        teamName: integration.metadata.teamName,
      },
    };

    const event = payload.event || {};

    switch (eventType) {
      case 'message':
      case 'message.channels':
      case 'message.groups':
      case 'message.im':
      case 'message.mpim':
        return this.transformMessageEvent(event, baseData, integration);

      case 'app_mention':
        return this.transformAppMentionEvent(event, baseData, integration);

      case 'reaction_added':
      case 'reaction_removed':
        return this.transformReactionEvent(event, baseData, integration);

      case 'channel_created':
      case 'channel_deleted':
      case 'channel_rename':
        return this.transformChannelEvent(event, baseData, integration);

      case 'member_joined_channel':
      case 'member_left_channel':
        return this.transformMemberEvent(event, baseData, integration);

      case 'team_join':
      case 'user_change':
        return this.transformUserEvent(event, baseData, integration);

      default:
        return {
          ...baseData,
          event,
          rawPayload: payload,
        };
    }
  }

  /**
   * Transform message events
   */
  private transformMessageEvent(event: any, baseData: any, integration: IntegrationDocument) {
    return {
      ...baseData,
      message: {
        type: event.subtype || 'message',
        text: event.text,
        user: event.user,
        channel: event.channel,
        channelType: event.channel_type,
        ts: event.ts,
        threadTs: event.thread_ts,
        blocks: event.blocks,
        attachments: event.attachments,
        files: event.files,
        edited: event.edited,
        hidden: event.hidden,
        botId: event.bot_id,
      },
      rawEvent: event,
    };
  }

  /**
   * Transform app mention events
   */
  private transformAppMentionEvent(event: any, baseData: any, integration: IntegrationDocument) {
    return {
      ...baseData,
      mention: {
        text: event.text,
        user: event.user,
        channel: event.channel,
        ts: event.ts,
        threadTs: event.thread_ts,
        blocks: event.blocks,
      },
      rawEvent: event,
    };
  }

  /**
   * Transform reaction events
   */
  private transformReactionEvent(event: any, baseData: any, integration: IntegrationDocument) {
    return {
      ...baseData,
      reaction: {
        name: event.reaction,
        user: event.user,
        item: event.item,
        itemUser: event.item_user,
        eventTs: event.event_ts,
      },
      rawEvent: event,
    };
  }

  /**
   * Transform channel events
   */
  private transformChannelEvent(event: any, baseData: any, integration: IntegrationDocument) {
    return {
      ...baseData,
      channel: {
        id: event.channel?.id,
        name: event.channel?.name,
        created: event.channel?.created,
        creator: event.channel?.creator,
        isChannel: event.channel?.is_channel,
        isPrivate: event.channel?.is_private,
      },
      rawEvent: event,
    };
  }

  /**
   * Transform member events
   */
  private transformMemberEvent(event: any, baseData: any, integration: IntegrationDocument) {
    return {
      ...baseData,
      member: {
        user: event.user,
        channel: event.channel,
        channelType: event.channel_type,
        team: event.team,
        inviter: event.inviter,
      },
      rawEvent: event,
    };
  }

  /**
   * Transform user events
   */
  private transformUserEvent(event: any, baseData: any, integration: IntegrationDocument) {
    return {
      ...baseData,
      user: {
        id: event.user?.id,
        name: event.user?.name,
        realName: event.user?.real_name,
        displayName: event.user?.profile?.display_name,
        email: event.user?.profile?.email,
        isBot: event.user?.is_bot,
        deleted: event.user?.deleted,
        timezone: event.user?.tz,
      },
      rawEvent: event,
    };
  }

  /**
   * Verify Slack webhook signature
   */
  private verifySlackSignature(headers: any, body: string): boolean {
    if (!this.slackSigningSecret) {
      this.logger.warn('Slack signing secret not configured, skipping signature verification');
      return true;
    }

    const signature = headers['x-slack-signature'];
    const timestamp = headers['x-slack-request-timestamp'];

    if (!signature || !timestamp) {
      this.logger.warn('Missing Slack signature or timestamp');
      return false;
    }

    // Check timestamp is not too old (5 minutes)
    const currentTime = Math.floor(Date.now() / 1000);
    if (Math.abs(currentTime - parseInt(timestamp)) > 300) {
      this.logger.warn('Slack webhook timestamp too old');
      return false;
    }

    // Compute expected signature
    const sigBaseString = `v0:${timestamp}:${body}`;
    const expectedSignature = 'v0=' + crypto
      .createHmac('sha256', this.slackSigningSecret)
      .update(sigBaseString)
      .digest('hex');

    // Compare signatures
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature),
    );
  }
}
