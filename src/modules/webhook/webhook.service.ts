import { Injectable, Logger, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { WebhookIngress } from './schemas/webhook-ingress.schema';
import { Integration, IntegrationDocument } from '../integration/schemas/integration.schema';
import { KafkaService } from '../kafka/kafka.service';
import { StorageService } from '../storage/storage.service';
import { SecurityService } from '../security/security.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);
  private readonly replayWindow = 5 * 60 * 1000; // 5 minutes in milliseconds

  constructor(
    @InjectModel(WebhookIngress.name)
    private readonly webhookIngressModel: Model<WebhookIngress>,
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly configService: ConfigService,
    private readonly kafkaService: KafkaService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly securityService: SecurityService,
  ) {}

  async processWebhook(
    provider: string,
    payload: any,
    signature: string,
    tenantId: string,
    metadata?: Record<string, any>,
  ): Promise<{ id: string; status: string }> {
    const webhookId = uuidv4();
    const correlationId = uuidv4();
    const receivedAt = new Date();

    try {
      // Verify webhook signature
      await this.verifyWebhookSignature(provider, payload, signature, tenantId, metadata);

      // Check for replay attacks
      await this.checkReplayProtection(provider, payload, receivedAt);

      // Store raw payload to S3
      const s3Key = await this.storageService.uploadPayload(
        `webhooks/${provider}/${tenantId}/${webhookId}.json`,
        payload,
      );

      // Create webhook ingress record
      const webhookIngress = new this.webhookIngressModel({
        id: webhookId,
        tenantId,
        provider,
        payload: {
          s3Key,
          size: JSON.stringify(payload).length,
          contentType: 'application/json',
        },
        signature,
        metadata,
        receivedAt,
        correlationId,
        status: 'received',
      });

      await webhookIngress.save();

      // Publish to Kafka for processing
      await this.kafkaService.publish('integration.inbound', {
        id: webhookId,
        tenantId,
        provider,
        correlationId,
        s3Key,
        receivedAt: receivedAt.toISOString(),
        metadata,
      });

      // Audit log
      await this.auditService.log({
        tenantId,
        action: 'webhook.received',
        resource: `webhook:${provider}`,
        resourceId: webhookId,
        correlationId,
        metadata: {
          provider,
          payloadSize: JSON.stringify(payload).length,
        },
      });

      this.logger.log(`Webhook processed: ${provider}/${webhookId} for tenant ${tenantId}`);

      return {
        id: webhookId,
        status: 'accepted',
      };
    } catch (error) {
      this.logger.error(`Failed to process webhook: ${error.message}`, error.stack);

      // Audit failed attempt
      await this.auditService.log({
        tenantId,
        action: 'webhook.failed',
        resource: `webhook:${provider}`,
        resourceId: webhookId,
        correlationId,
        error: error.message,
        metadata: {
          provider,
        },
      });

      throw error;
    }
  }

  private async verifyWebhookSignature(
    provider: string,
    payload: any,
    signature: string,
    tenantId: string,
    metadata?: Record<string, any>,
  ): Promise<void> {
    // Fetch webhook secret from Integration collection for this tenant
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: provider,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException(`No active ${provider} integration found for tenant`);
    }

    const secret = integration.metadata?.webhookSecret;
    
    if (!secret) {
      throw new UnauthorizedException(`No webhook secret configured for ${provider} integration`);
    }

    let isValid = false;
    const payloadString = JSON.stringify(payload);

    switch (provider) {
      case 'github':
      case 'dependabot':
        // GitHub uses HMAC-SHA256 with 'sha256=' prefix
        const expectedGithubSignature = `sha256=${crypto
          .createHmac('sha256', secret)
          .update(payloadString)
          .digest('hex')}`;
        isValid = crypto.timingSafeEqual(
          Buffer.from(signature),
          Buffer.from(expectedGithubSignature),
        );
        break;

      case 'snyk':
        // Snyk uses HMAC-SHA256
        const expectedSnykSignature = crypto
          .createHmac('sha256', secret)
          .update(payloadString)
          .digest('hex');
        isValid = crypto.timingSafeEqual(
          Buffer.from(signature),
          Buffer.from(expectedSnykSignature),
        );
        break;

      case 'gitlab':
        // GitLab uses a simple token comparison
        isValid = crypto.timingSafeEqual(
          Buffer.from(signature),
          Buffer.from(secret),
        );
        break;

      case 'jira':
        // Jira uses HMAC-SHA256
        const expectedJiraSignature = crypto
          .createHmac('sha256', secret)
          .update(payloadString)
          .digest('base64');
        isValid = crypto.timingSafeEqual(
          Buffer.from(signature),
          Buffer.from(expectedJiraSignature),
        );
        break;

      case 'slack':
        // Slack uses HMAC-SHA256 with timestamp
        if (!metadata?.timestamp) {
          throw new BadRequestException('Missing Slack timestamp');
        }
        const slackBaseString = `v0:${metadata.timestamp}:${payloadString}`;
        const expectedSlackSignature = `v0=${crypto
          .createHmac('sha256', secret)
          .update(slackBaseString)
          .digest('hex')}`;
        isValid = crypto.timingSafeEqual(
          Buffer.from(signature),
          Buffer.from(expectedSlackSignature),
        );
        break;

      default:
        // Generic HMAC-SHA256 verification
        const expectedSignature = crypto
          .createHmac('sha256', secret)
          .update(payloadString)
          .digest('hex');
        isValid = crypto.timingSafeEqual(
          Buffer.from(signature),
          Buffer.from(expectedSignature),
        );
    }

    if (!isValid) {
      throw new BadRequestException(`Invalid webhook signature for provider: ${provider}`);
    }
  }

  private async checkReplayProtection(
    provider: string,
    payload: any,
    receivedAt: Date,
  ): Promise<void> {
    // Check if payload has a timestamp field
    let payloadTimestamp: Date | null = null;

    // Extract timestamp based on provider
    switch (provider) {
      case 'github':
      case 'dependabot':
        if (payload.created_at) {
          payloadTimestamp = new Date(payload.created_at);
        }
        break;
      case 'slack':
        if (payload.event?.event_ts) {
          payloadTimestamp = new Date(parseFloat(payload.event.event_ts) * 1000);
        }
        break;
      case 'jira':
        if (payload.timestamp) {
          payloadTimestamp = new Date(payload.timestamp);
        }
        break;
    }

    if (payloadTimestamp) {
      const timeDiff = Math.abs(receivedAt.getTime() - payloadTimestamp.getTime());
      if (timeDiff > this.replayWindow) {
        throw new BadRequestException(
          `Webhook replay protection triggered: timestamp outside acceptable window`,
        );
      }
    }

    // Check for duplicate webhook by creating a hash of the payload
    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    const recentWebhook = await this.webhookIngressModel.findOne({
      provider,
      payloadHash,
      receivedAt: {
        $gte: new Date(receivedAt.getTime() - this.replayWindow),
      },
    });

    if (recentWebhook) {
      throw new BadRequestException(
        `Duplicate webhook detected within replay window`,
      );
    }
  }

  async getWebhookStatus(webhookId: string): Promise<any> {
    const webhook = await this.webhookIngressModel.findOne({ id: webhookId });
    
    if (!webhook) {
      throw new BadRequestException(`Webhook not found: ${webhookId}`);
    }

    return {
      id: webhook.id,
      provider: webhook.provider,
      status: webhook.status,
      receivedAt: webhook.receivedAt,
      processedAt: webhook.processedAt,
      error: webhook.error,
    };
  }

  async listWebhooks(
    tenantId: string,
    filters?: {
      provider?: string;
      status?: string;
      startDate?: Date;
      endDate?: Date;
    },
  ): Promise<any[]> {
    const query: any = { tenantId };

    if (filters?.provider) {
      query.provider = filters.provider;
    }

    if (filters?.status) {
      query.status = filters.status;
    }

    if (filters?.startDate || filters?.endDate) {
      query.receivedAt = {};
      if (filters.startDate) {
        query.receivedAt.$gte = filters.startDate;
      }
      if (filters.endDate) {
        query.receivedAt.$lte = filters.endDate;
      }
    }

    const webhooks = await this.webhookIngressModel
      .find(query)
      .sort({ receivedAt: -1 })
      .limit(100)
      .select('id provider status receivedAt processedAt error');

    return webhooks;
  }
}