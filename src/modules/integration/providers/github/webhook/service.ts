import { Injectable, Logger, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { WebhookIngress } from '@/modules/webhook/schemas/webhook-ingress.schema';
import { KafkaService } from '@/modules/kafka/kafka.service';
import { StorageService } from '@/modules/storage/storage.service';
import { AuditService } from '@/modules/audit/audit.service';

interface GitHubEventMetadata {
  eventType: string;
  deliveryId?: string;
  repository?: {
    id: number;
    name: string;
    full_name: string;
    owner: string;
  };
  sender?: {
    id: number;
    login: string;
    type: string;
  };
  action?: string;
}

@Injectable()
export class GitHubWebhookService {
  private readonly logger = new Logger(GitHubWebhookService.name);
  private readonly replayWindow = 5 * 60 * 1000; // 5 minutes

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    @InjectModel(WebhookIngress.name)
    private readonly webhookIngressModel: Model<WebhookIngress>,
    private readonly configService: ConfigService,
    private readonly kafkaService: KafkaService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Process incoming GitHub webhook
   */
  async processGitHubWebhook(
    tenantId: string,
    payload: any,
    signature: string,
    eventType: string,
    deliveryId?: string,
  ): Promise<{ id: string; status: string }> {
    const webhookId = uuidv4();
    const correlationId = deliveryId || uuidv4();
    const receivedAt = new Date();

    try {
      // Verify webhook signature
      await this.verifyGitHubSignature(tenantId, payload, signature);

      // Check for replay attacks
      await this.checkReplayProtection(payload, receivedAt, correlationId);

      // Extract metadata
      const metadata = this.extractMetadata(payload, eventType);

      // Store raw payload to S3
      const s3Key = await this.storageService.uploadPayload(
        `webhooks/github/${tenantId}/${webhookId}.json`,
        payload,
      );

      // Create webhook ingress record
      const webhookIngress = new this.webhookIngressModel({
        id: webhookId,
        tenantId,
        provider: 'github',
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
        provider: 'github',
        eventType,
        correlationId,
        s3Key,
        receivedAt: receivedAt.toISOString(),
        metadata,
      });

      // Audit log
      await this.auditService.log({
        tenantId,
        action: 'webhook.github.received',
        resource: `webhook:github`,
        resourceId: webhookId,
        correlationId,
        metadata: {
          eventType,
          repository: metadata.repository?.full_name,
          action: metadata.action,
          payloadSize: JSON.stringify(payload).length,
        },
      });

      this.logger.log(
        `GitHub webhook processed: ${eventType} - ${metadata.repository?.full_name || 'unknown'} ` +
        `(webhook: ${webhookId}, tenant: ${tenantId})`
      );

      return {
        id: webhookId,
        status: 'accepted',
      };
    } catch (error) {
      this.logger.error(
        `Failed to process GitHub webhook: ${error.message}`,
        error.stack
      );

      // Audit failed attempt
      await this.auditService.log({
        tenantId,
        action: 'webhook.github.failed',
        resource: `webhook:github`,
        resourceId: webhookId,
        correlationId,
        error: error.message,
        metadata: {
          eventType,
        },
      });

      throw error;
    }
  }

  /**
   * Verify GitHub webhook signature using HMAC-SHA256
   */
  private async verifyGitHubSignature(
    tenantId: string,
    payload: any,
    signature: string,
  ): Promise<void> {
    if (!signature || !signature.startsWith('sha256=')) {
      throw new BadRequestException('Invalid GitHub signature format');
    }

    // Fetch webhook secret from Integration collection
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'github',
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('No active GitHub integration found for tenant');
    }

    const secret = integration.metadata?.webhookSecret;
    
    if (!secret) {
      throw new UnauthorizedException('No webhook secret configured for GitHub integration');
    }

    // Calculate expected signature
    const payloadString = JSON.stringify(payload);
    const expectedSignature = `sha256=${crypto
      .createHmac('sha256', secret)
      .update(payloadString)
      .digest('hex')}`;

    // Constant-time comparison to prevent timing attacks
    const isValid = crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature),
    );

    if (!isValid) {
      throw new UnauthorizedException('Invalid GitHub webhook signature');
    }
  }

  /**
   * Check for replay attacks and duplicate webhooks
   */
  private async checkReplayProtection(
    payload: any,
    receivedAt: Date,
    correlationId: string,
  ): Promise<void> {
    // Check for duplicate delivery ID
    const existingWebhook = await this.webhookIngressModel.findOne({
      correlationId,
      provider: 'github',
    });

    if (existingWebhook) {
      throw new BadRequestException(
        `Duplicate GitHub webhook detected: delivery ID ${correlationId} already processed`
      );
    }

    // Check timestamp if available (for certain event types)
    if (payload.repository?.pushed_at) {
      const pushedAt = new Date(payload.repository.pushed_at * 1000);
      const timeDiff = Math.abs(receivedAt.getTime() - pushedAt.getTime());
      
      // Allow 24 hours difference for pushed_at (it's not real-time)
      if (timeDiff > 24 * 60 * 60 * 1000) {
        this.logger.warn(
          `GitHub webhook timestamp outside normal window: ${timeDiff}ms difference`
        );
      }
    }

    // Create hash of payload to detect exact duplicates
    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    const recentDuplicate = await this.webhookIngressModel.findOne({
      provider: 'github',
      payloadHash,
      receivedAt: {
        $gte: new Date(receivedAt.getTime() - this.replayWindow),
      },
    });

    if (recentDuplicate) {
      throw new BadRequestException(
        `Duplicate GitHub webhook payload detected within replay window`
      );
    }
  }

  /**
   * Extract metadata from GitHub webhook payload
   */
  private extractMetadata(payload: any, eventType: string): GitHubEventMetadata {
    const metadata: GitHubEventMetadata = {
      eventType,
    };

    // Extract repository info
    if (payload.repository) {
      metadata.repository = {
        id: payload.repository.id,
        name: payload.repository.name,
        full_name: payload.repository.full_name,
        owner: payload.repository.owner?.login || payload.repository.owner?.name,
      };
    }

    // Extract sender info
    if (payload.sender) {
      metadata.sender = {
        id: payload.sender.id,
        login: payload.sender.login,
        type: payload.sender.type,
      };
    }

    // Extract action for events that have it
    if (payload.action) {
      metadata.action = payload.action;
    }

    return metadata;
  }

  /**
   * Get webhook delivery status
   */
  async getWebhookStatus(webhookId: string): Promise<any> {
    const webhook = await this.webhookIngressModel.findOne({ 
      id: webhookId,
      provider: 'github',
    });
    
    if (!webhook) {
      throw new BadRequestException(`GitHub webhook not found: ${webhookId}`);
    }

    return {
      id: webhook.id,
      provider: webhook.provider,
      status: webhook.status,
      eventType: webhook.metadata?.eventType,
      repository: webhook.metadata?.repository,
      receivedAt: webhook.receivedAt,
      processedAt: webhook.processedAt,
      error: webhook.error,
    };
  }

  /**
   * List GitHub webhooks for a tenant
   */
  async listWebhooks(
    tenantId: string,
    filters?: {
      eventType?: string;
      repository?: string;
      status?: string;
      startDate?: Date;
      endDate?: Date;
    },
  ): Promise<any[]> {
    const query: any = { 
      tenantId,
      provider: 'github',
    };

    if (filters?.eventType) {
      query['metadata.eventType'] = filters.eventType;
    }

    if (filters?.repository) {
      query['metadata.repository.full_name'] = filters.repository;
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
      .select('id status metadata receivedAt processedAt error');

    return webhooks.map(webhook => ({
      id: webhook.id,
      status: webhook.status,
      eventType: webhook.metadata?.eventType,
      repository: webhook.metadata?.repository?.full_name,
      action: webhook.metadata?.action,
      receivedAt: webhook.receivedAt,
      processedAt: webhook.processedAt,
      error: webhook.error,
    }));
  }
}
