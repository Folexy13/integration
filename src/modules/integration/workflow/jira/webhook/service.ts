import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'node:crypto';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { WebhookIngress, WebhookIngressDocument } from '@/modules/webhook/schemas/webhook-ingress.schema';
import { KafkaProducerService } from '@/modules/kafka/kafka-producer.service';
import { StorageService } from '@/modules/storage/storage.service';
import { AuditService } from '@/modules/audit/audit.service';

@Injectable()
export class JiraWebhookService {
  private readonly logger = new Logger(JiraWebhookService.name);

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    @InjectModel(WebhookIngress.name)
    private readonly webhookIngressModel: Model<WebhookIngressDocument>,
    private readonly kafkaProducerService: KafkaProducerService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Process incoming Jira webhook
   */
  async processWebhook(tenantId: string, headers: any, payload: any) {
    this.logger.log(`Processing Jira webhook for tenant ${tenantId}`);

    // Find integration by tenant
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'jira',
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('No active Jira integration found for this tenant');
    }

    // Verify webhook (check if event type is enabled)
    const eventType = payload.webhookEvent;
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
      id: `jira-${tenantId}-${Date.now()}`,
      tenantId,
      provider: 'jira',
      payload: {
        s3Key: '',
        size: JSON.stringify(payload).length,
        contentType: 'application/json',
      },
      metadata: {
        integrationId: integration.id,
        eventType,
        headers,
      },
      receivedAt: new Date(),
      correlationId: `jira-${tenantId}-${Date.now()}`,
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
        integrationType: 'jira',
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
        action: 'jira.webhook.processed',
        resource: 'webhook',
        resourceId: webhookIngress.id,
        metadata: {
          integrationId: integration.id,
          eventType,
          ...metadata,
        },
      });

      this.logger.log(`Jira webhook ${webhookIngress.id} processed successfully`);

      return {
        success: true,
        webhookId: webhookIngress.id,
        eventType,
      };
    } catch (error) {
      this.logger.error('Failed to process Jira webhook', error);
      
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
      timestamp: payload.timestamp || new Date().toISOString(),
    };

    // Issue events
    if (payload.issue) {
      metadata.issueKey = payload.issue.key;
      metadata.issueId = payload.issue.id;
      metadata.issueSummary = payload.issue.fields?.summary;
      metadata.issueType = payload.issue.fields?.issuetype?.name;
      metadata.projectKey = payload.issue.fields?.project?.key;
    }

    // User info
    if (payload.user) {
      metadata.userAccountId = payload.user.accountId;
      metadata.userDisplayName = payload.user.displayName;
    }

    // Comment events
    if (payload.comment) {
      metadata.commentId = payload.comment.id;
    }

    // Changelog
    if (payload.changelog) {
      metadata.changelogId = payload.changelog.id;
      metadata.changedFields = payload.changelog.items?.map((item: any) => item.field) || [];
    }

    return metadata;
  }

  /**
   * Transform webhook payload to standardized format
   */
  private transformWebhookPayload(payload: any, eventType: string, integration: IntegrationDocument) {
    const baseData = {
      eventType,
      timestamp: payload.timestamp || new Date().toISOString(),
      integration: {
        id: integration.id,
        name: integration.name,
        type: integration.type,
        cloudId: integration.metadata.cloudId,
        siteName: integration.metadata.siteName,
        siteUrl: integration.metadata.siteUrl,
      },
    };

    switch (eventType) {
      case 'jira:issue_created':
      case 'jira:issue_updated':
      case 'jira:issue_deleted':
        return this.transformIssueEvent(payload, eventType, baseData, integration);

      case 'comment_created':
      case 'comment_updated':
      case 'comment_deleted':
        return this.transformCommentEvent(payload, eventType, baseData, integration);

      case 'worklog_updated':
        return this.transformWorklogEvent(payload, eventType, baseData, integration);

      case 'issue_property_set':
      case 'issue_property_deleted':
        return this.transformPropertyEvent(payload, eventType, baseData, integration);

      default:
        // Return raw payload for unhandled event types
        return {
          ...baseData,
          rawPayload: payload,
        };
    }
  }

  /**
   * Transform issue events
   */
  private transformIssueEvent(payload: any, eventType: string, baseData: any, integration: IntegrationDocument) {
    const issue = payload.issue;
    const fields = issue.fields || {};
    const changelog = payload.changelog;

    return {
      ...baseData,
      issue: {
        id: issue.id,
        key: issue.key,
        self: issue.self,
        url: `${integration.metadata.siteUrl}/browse/${issue.key}`,
        summary: fields.summary,
        description: fields.description,
        issueType: {
          id: fields.issuetype?.id,
          name: fields.issuetype?.name,
          iconUrl: fields.issuetype?.iconUrl,
        },
        status: {
          id: fields.status?.id,
          name: fields.status?.name,
          statusCategory: fields.status?.statusCategory?.name,
        },
        priority: {
          id: fields.priority?.id,
          name: fields.priority?.name,
          iconUrl: fields.priority?.iconUrl,
        },
        project: {
          id: fields.project?.id,
          key: fields.project?.key,
          name: fields.project?.name,
        },
        assignee: fields.assignee ? {
          accountId: fields.assignee.accountId,
          displayName: fields.assignee.displayName,
          emailAddress: fields.assignee.emailAddress,
          avatarUrl: fields.assignee.avatarUrls?.['48x48'],
        } : null,
        reporter: fields.reporter ? {
          accountId: fields.reporter.accountId,
          displayName: fields.reporter.displayName,
          emailAddress: fields.reporter.emailAddress,
          avatarUrl: fields.reporter.avatarUrls?.['48x48'],
        } : null,
        labels: fields.labels || [],
        components: fields.components?.map((c: any) => ({
          id: c.id,
          name: c.name,
        })) || [],
        created: fields.created,
        updated: fields.updated,
        resolutionDate: fields.resolutiondate,
      },
      user: payload.user ? {
        accountId: payload.user.accountId,
        displayName: payload.user.displayName,
        emailAddress: payload.user.emailAddress,
        avatarUrl: payload.user.avatarUrls?.['48x48'],
      } : null,
      changelog: changelog ? {
        id: changelog.id,
        items: changelog.items?.map((item: any) => ({
          field: item.field,
          fieldtype: item.fieldtype,
          fieldId: item.fieldId,
          from: item.from,
          fromString: item.fromString,
          to: item.to,
          toString: item.toString,
        })) || [],
      } : null,
      rawPayload: payload,
    };
  }

  /**
   * Transform comment events
   */
  private transformCommentEvent(payload: any, eventType: string, baseData: any, integration: IntegrationDocument) {
    const comment = payload.comment;
    const issue = payload.issue;

    return {
      ...baseData,
      issue: {
        id: issue.id,
        key: issue.key,
        self: issue.self,
        url: `${integration.metadata.siteUrl}/browse/${issue.key}`,
        summary: issue.fields?.summary,
      },
      comment: {
        id: comment.id,
        self: comment.self,
        body: comment.body,
        author: comment.author ? {
          accountId: comment.author.accountId,
          displayName: comment.author.displayName,
          emailAddress: comment.author.emailAddress,
          avatarUrl: comment.author.avatarUrls?.['48x48'],
        } : null,
        updateAuthor: comment.updateAuthor ? {
          accountId: comment.updateAuthor.accountId,
          displayName: comment.updateAuthor.displayName,
        } : null,
        created: comment.created,
        updated: comment.updated,
        visibility: comment.visibility,
      },
      user: payload.user ? {
        accountId: payload.user.accountId,
        displayName: payload.user.displayName,
      } : null,
      rawPayload: payload,
    };
  }

  /**
   * Transform worklog events
   */
  private transformWorklogEvent(payload: any, eventType: string, baseData: any, integration: IntegrationDocument) {
    const worklog = payload.worklog;
    const issue = payload.issue;

    return {
      ...baseData,
      issue: {
        id: issue.id,
        key: issue.key,
        self: issue.self,
        url: `${integration.metadata.siteUrl}/browse/${issue.key}`,
        summary: issue.fields?.summary,
      },
      worklog: {
        id: worklog.id,
        self: worklog.self,
        author: worklog.author ? {
          accountId: worklog.author.accountId,
          displayName: worklog.author.displayName,
        } : null,
        updateAuthor: worklog.updateAuthor ? {
          accountId: worklog.updateAuthor.accountId,
          displayName: worklog.updateAuthor.displayName,
        } : null,
        comment: worklog.comment,
        created: worklog.created,
        updated: worklog.updated,
        started: worklog.started,
        timeSpent: worklog.timeSpent,
        timeSpentSeconds: worklog.timeSpentSeconds,
      },
      user: payload.user ? {
        accountId: payload.user.accountId,
        displayName: payload.user.displayName,
      } : null,
      rawPayload: payload,
    };
  }

  /**
   * Transform property events
   */
  private transformPropertyEvent(payload: any, eventType: string, baseData: any, integration: IntegrationDocument) {
    const property = payload.property;
    const issue = payload.issue;

    return {
      ...baseData,
      issue: {
        id: issue.id,
        key: issue.key,
        self: issue.self,
        url: `${integration.metadata.siteUrl}/browse/${issue.key}`,
      },
      property: {
        key: property.key,
        value: property.value,
      },
      user: payload.user ? {
        accountId: payload.user.accountId,
        displayName: payload.user.displayName,
      } : null,
      rawPayload: payload,
    };
  }

  /**
   * Verify webhook authenticity
   * Note: Atlassian uses token-based verification
   */
  async verifyWebhook(headers: any, payload: any, webhookSecret: string): Promise<boolean> {
    // Atlassian doesn't send HMAC signatures
    // Verification relies on the webhook URL being secret and HTTPS
    
    // Basic verification: check user-agent
    const userAgent = headers['user-agent'] || '';
    if (!userAgent.includes('Atlassian')) {
      this.logger.warn('Webhook verification failed: Invalid user-agent');
      return false;
    }

    // Additional verification can include:
    // - IP whitelisting
    // - Custom token in URL query parameters
    // - Checking webhook ID against registered webhooks

    return true;
  }
}
