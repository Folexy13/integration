import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { WebhookIngress } from '@/modules/webhook/schemas/webhook-ingress.schema';
import { KafkaService } from '@/modules/kafka/kafka.service';
import { StorageService } from '@/modules/storage/storage.service';
import { AuditService } from '@/modules/audit/audit.service';

interface BitbucketEventMetadata {
  eventType: string;
  requestUuid?: string;
  hookUuid?: string;
  repository?: {
    uuid: string;
    name: string;
    fullName: string;
    workspace: string;
  };
  actor?: {
    username: string;
    displayName: string;
    uuid: string;
  };
  action?: string;
}

@Injectable()
export class BitbucketWebhookService {
  private readonly logger = new Logger(BitbucketWebhookService.name);

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    @InjectModel(WebhookIngress.name)
    private readonly webhookIngressModel: Model<WebhookIngress>,
    private readonly kafkaService: KafkaService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Process incoming webhook from Bitbucket
   */
  async processWebhook(tenantId: string, payload: any, headers: any) {
    const eventType = headers['x-event-key'];
    const requestUuid = headers['x-request-uuid'];
    const webhookId = uuidv4();
    const correlationId = requestUuid || uuidv4();
    const receivedAt = new Date();
    
    this.logger.log(`Received Bitbucket webhook: ${eventType} for tenant ${tenantId}`);

    try {
      // Find active integration for this tenant
      const integration = await this.integrationModel.findOne({
        tenantId,
        type: 'bitbucket',
        active: true,
      });

      if (!integration) {
        this.logger.warn(`No active Bitbucket integration found for tenant ${tenantId}`);
        return { success: false, message: 'No active integration found' };
      }

      // Check if this event is enabled
      const enabledEvents = integration.enabledEvents || [];
      if (!enabledEvents.includes(eventType)) {
        this.logger.log(`Event ${eventType} not enabled for tenant ${tenantId}`);
        return { success: true, message: 'Event not enabled, skipping' };
      }

      // Extract metadata
      const metadata = this.extractMetadata(payload, eventType, headers);

      // Store raw payload to S3
      const s3Key = await this.storageService.uploadPayload(
        `webhooks/bitbucket/${tenantId}/${webhookId}.json`,
        payload,
      );

      // Create webhook ingress record
      const webhookIngress = new this.webhookIngressModel({
        id: webhookId,
        tenantId,
        provider: 'bitbucket',
        payload: {
          s3Key,
          size: JSON.stringify(payload).length,
          contentType: 'application/json',
        },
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
        provider: 'bitbucket',
        eventType,
        correlationId,
        s3Key,
        receivedAt: receivedAt.toISOString(),
        metadata,
      });

      // Audit log
      await this.auditService.log({
        tenantId,
        action: 'webhook.bitbucket.received',
        resource: `webhook:bitbucket`,
        resourceId: webhookId,
        correlationId,
        metadata: {
          eventType,
          repository: metadata.repository?.fullName,
          payloadSize: JSON.stringify(payload).length,
        },
      });

      this.logger.log(`Published Bitbucket event ${eventType} to Kafka for tenant ${tenantId}`);

      return { 
        success: true, 
        message: 'Webhook processed successfully',
        id: webhookId,
      };
    } catch (error) {
      this.logger.error(`Failed to publish Bitbucket webhook to Kafka`, error);

      // Audit failed attempt
      await this.auditService.log({
        tenantId,
        action: 'webhook.bitbucket.failed',
        resource: `webhook:bitbucket`,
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
   * Extract metadata from Bitbucket webhook payload
   */
  private extractMetadata(payload: any, eventType: string, headers: any): BitbucketEventMetadata {
    const metadata: BitbucketEventMetadata = {
      eventType,
      requestUuid: headers['x-request-uuid'],
      hookUuid: headers['x-hook-uuid'],
    };

    // Extract repository info
    if (payload.repository) {
      metadata.repository = {
        uuid: payload.repository.uuid,
        name: payload.repository.name,
        fullName: payload.repository.full_name,
        workspace: payload.repository.workspace?.slug,
      };
    }

    // Extract actor info
    if (payload.actor) {
      metadata.actor = {
        username: payload.actor.username,
        displayName: payload.actor.display_name,
        uuid: payload.actor.uuid,
      };
    }

    // Extract action for events that have it
    if (payload.pullrequest?.state) {
      metadata.action = payload.pullrequest.state;
    }

    return metadata;
  }

  /**
   * Transform Bitbucket webhook payload to standardized format (deprecated - moved to consumer)
   */
  private transformWebhookPayload(eventType: string, payload: any, integration: IntegrationDocument) {
    const baseData = {
      eventType,
      timestamp: new Date(),
      integration: {
        id: integration.id,
        name: integration.name,
      },
    };

    switch (eventType) {
      case 'repo:push':
        return {
          ...baseData,
          repository: {
            uuid: payload.repository?.uuid,
            name: payload.repository?.name,
            fullName: payload.repository?.full_name,
            workspace: payload.repository?.workspace?.slug,
          },
          push: {
            changes: payload.push?.changes?.map((change: any) => ({
              new: {
                type: change.new?.type,
                name: change.new?.name,
                target: {
                  hash: change.new?.target?.hash,
                  message: change.new?.target?.message,
                  author: {
                    user: change.new?.target?.author?.user?.username,
                  },
                  date: change.new?.target?.date,
                },
              },
              old: change.old ? {
                type: change.old?.type,
                name: change.old?.name,
                target: {
                  hash: change.old?.target?.hash,
                },
              } : null,
              created: change.created,
              closed: change.closed,
              forced: change.forced,
              commits: change.commits?.map((commit: any) => ({
                hash: commit.hash,
                message: commit.message,
                author: {
                  user: commit.author?.user?.username,
                },
                date: commit.date,
              })),
            })),
          },
          actor: {
            username: payload.actor?.username,
            displayName: payload.actor?.display_name,
            uuid: payload.actor?.uuid,
          },
        };

      case 'pullrequest:created':
      case 'pullrequest:updated':
      case 'pullrequest:fulfilled':
      case 'pullrequest:rejected':
      case 'pullrequest:approved':
      case 'pullrequest:unapproved':
        return {
          ...baseData,
          repository: {
            uuid: payload.repository?.uuid,
            name: payload.repository?.name,
            fullName: payload.repository?.full_name,
            workspace: payload.repository?.workspace?.slug,
          },
          pullRequest: {
            id: payload.pullrequest?.id,
            title: payload.pullrequest?.title,
            description: payload.pullrequest?.description,
            state: payload.pullrequest?.state,
            author: {
              username: payload.pullrequest?.author?.username,
              displayName: payload.pullrequest?.author?.display_name,
              uuid: payload.pullrequest?.author?.uuid,
            },
            source: {
              branch: payload.pullrequest?.source?.branch?.name,
              commit: payload.pullrequest?.source?.commit?.hash,
            },
            destination: {
              branch: payload.pullrequest?.destination?.branch?.name,
              commit: payload.pullrequest?.destination?.commit?.hash,
            },
            createdOn: payload.pullrequest?.created_on,
            updatedOn: payload.pullrequest?.updated_on,
            links: {
              html: payload.pullrequest?.links?.html?.href,
            },
          },
          actor: {
            username: payload.actor?.username,
            displayName: payload.actor?.display_name,
            uuid: payload.actor?.uuid,
          },
        };

      case 'issue:created':
      case 'issue:updated':
      case 'issue:comment_created':
        return {
          ...baseData,
          repository: {
            uuid: payload.repository?.uuid,
            name: payload.repository?.name,
            fullName: payload.repository?.full_name,
            workspace: payload.repository?.workspace?.slug,
          },
          issue: {
            id: payload.issue?.id,
            title: payload.issue?.title,
            content: payload.issue?.content?.raw,
            state: payload.issue?.state,
            kind: payload.issue?.kind,
            priority: payload.issue?.priority,
            reporter: {
              username: payload.issue?.reporter?.username,
              displayName: payload.issue?.reporter?.display_name,
              uuid: payload.issue?.reporter?.uuid,
            },
            assignee: payload.issue?.assignee ? {
              username: payload.issue?.assignee?.username,
              displayName: payload.issue?.assignee?.display_name,
              uuid: payload.issue?.assignee?.uuid,
            } : null,
            createdOn: payload.issue?.created_on,
            updatedOn: payload.issue?.updated_on,
            links: {
              html: payload.issue?.links?.html?.href,
            },
          },
          comment: payload.comment ? {
            id: payload.comment?.id,
            content: payload.comment?.content?.raw,
            user: {
              username: payload.comment?.user?.username,
              displayName: payload.comment?.user?.display_name,
              uuid: payload.comment?.user?.uuid,
            },
            createdOn: payload.comment?.created_on,
          } : null,
          actor: {
            username: payload.actor?.username,
            displayName: payload.actor?.display_name,
            uuid: payload.actor?.uuid,
          },
        };

      // Pipeline events
      case 'repo:commit_status_created':
      case 'repo:commit_status_updated':
        return this.transformCommitStatusEvent(payload, eventType, integration);

      case 'pipeline:started':
      case 'pipeline:in_progress':
      case 'pipeline:successful':
      case 'pipeline:failed':
      case 'pipeline:stopped':
      case 'pipeline:error':
        return this.transformPipelineEvent(payload, eventType, integration);

      case 'pipeline:step_started':
      case 'pipeline:step_completed':
      case 'pipeline:step_failed':
        return this.transformPipelineStepEvent(payload, eventType, integration);

      default:
        // Return raw payload for unhandled event types
        return {
          ...baseData,
          rawPayload: payload,
        };
    }
  }

  /**
   * Transform pipeline event to standardized format
   */
  private transformPipelineEvent(payload: any, eventType: string, integration: IntegrationDocument) {
    const pipeline = payload.pipeline;
    const repository = payload.repository;
    const actor = payload.actor;

    // Calculate duration if completed
    let durationInSeconds: number | undefined;
    if (pipeline.completed_on) {
      const started = new Date(pipeline.created_on);
      const completed = new Date(pipeline.completed_on);
      durationInSeconds = Math.floor((completed.getTime() - started.getTime()) / 1000);
    }

    // Extract commit information
    const commit = pipeline.target?.commit || {};

    return {
      eventType: eventType.replace(':', '.'), // Convert to 'pipeline.started' format
      timestamp: new Date().toISOString(),
      integration: {
        id: integration.id,
        name: integration.name,
        type: integration.type,
      },
      repository: {
        uuid: repository.uuid,
        name: repository.name,
        fullName: repository.full_name,
        workspace: repository.workspace?.slug,
        isPrivate: repository.is_private,
        htmlUrl: repository.links?.html?.href,
      },
      pipeline: {
        uuid: pipeline.uuid,
        buildNumber: pipeline.build_number,
        state: pipeline.state?.name,
        result: pipeline.state?.result?.name,
        createdOn: pipeline.created_on,
        completedOn: pipeline.completed_on,
        durationInSeconds,
        buildSecondsUsed: pipeline.build_seconds_used,
        trigger: {
          name: pipeline.trigger?.name,
          type: pipeline.trigger?.type,
        },
        target: {
          type: pipeline.target?.type,
          refType: pipeline.target?.ref_type,
          refName: pipeline.target?.ref_name,
          commit: {
            hash: commit.hash,
            message: commit.message,
            author: commit.author?.raw,
            date: commit.date,
          },
          selector: pipeline.target?.selector,
        },
        creator: {
          displayName: pipeline.creator?.display_name,
          uuid: pipeline.creator?.uuid,
          username: pipeline.creator?.username,
        },
        links: {
          self: pipeline.links?.self?.href,
          steps: pipeline.links?.steps?.href,
        },
      },
      actor: {
        username: actor?.username,
        displayName: actor?.display_name,
        uuid: actor?.uuid,
        accountId: actor?.account_id,
      },
      rawPayload: payload,
    };
  }

  /**
   * Transform pipeline step event to standardized format
   */
  private transformPipelineStepEvent(payload: any, eventType: string, integration: IntegrationDocument) {
    const step = payload.pipeline_step;
    const pipeline = payload.pipeline;
    const repository = payload.repository;

    // Calculate duration if completed
    let durationInSeconds: number | undefined;
    if (step.completed_on && step.started_on) {
      const started = new Date(step.started_on);
      const completed = new Date(step.completed_on);
      durationInSeconds = Math.floor((completed.getTime() - started.getTime()) / 1000);
    }

    return {
      eventType: eventType.replace(':', '.'), // Convert to 'pipeline.step.started' format
      timestamp: new Date().toISOString(),
      integration: {
        id: integration.id,
        name: integration.name,
        type: integration.type,
      },
      repository: {
        uuid: repository.uuid,
        name: repository.name,
        fullName: repository.full_name,
        workspace: repository.workspace?.slug,
      },
      pipeline: {
        uuid: pipeline.uuid,
        buildNumber: pipeline.build_number,
      },
      step: {
        uuid: step.uuid,
        name: step.name,
        state: step.state?.name,
        result: step.state?.result?.name,
        startedOn: step.started_on,
        completedOn: step.completed_on,
        durationInSeconds,
        scriptCommands: step.script_commands,
        image: step.image?.name,
        setupCommands: step.setup_commands,
        links: {
          self: step.links?.self?.href,
          log: step.links?.log?.href,
        },
      },
      rawPayload: payload,
    };
  }

  /**
   * Transform commit status event (for external CI tools)
   */
  private transformCommitStatusEvent(payload: any, eventType: string, integration: IntegrationDocument) {
    const commitStatus = payload.commit_status;
    const repository = payload.repository;

    return {
      eventType: eventType.replace(':', '.'),
      timestamp: new Date().toISOString(),
      integration: {
        id: integration.id,
        name: integration.name,
        type: integration.type,
      },
      repository: {
        uuid: repository.uuid,
        name: repository.name,
        fullName: repository.full_name,
        workspace: repository.workspace?.slug,
      },
      commitStatus: {
        uuid: commitStatus.uuid,
        key: commitStatus.key,
        name: commitStatus.name,
        description: commitStatus.description,
        state: commitStatus.state, // INPROGRESS, SUCCESSFUL, FAILED, STOPPED
        url: commitStatus.url,
        refname: commitStatus.refname,
        commit: {
          hash: commitStatus.commit?.hash,
          type: commitStatus.commit?.type,
        },
        createdOn: commitStatus.created_on,
        updatedOn: commitStatus.updated_on,
      },
      rawPayload: payload,
    };
  }

  /**
   * Verify webhook authenticity
   * Note: Bitbucket doesn't support webhook secrets natively
   * Implement custom verification or IP whitelisting
   */
  async verifyWebhook(headers: any, payload: any): Promise<boolean> {
    // Bitbucket webhook verification options:
    // 1. IP whitelisting - check if request comes from Bitbucket's IPs
    // 2. Custom token in webhook URL query parameter
    // 3. UUID verification - ensure webhook UUID matches stored webhooks
    
    // For now, we'll do basic verification
    const userAgent = headers['user-agent'];
    
    // Check if request is from Bitbucket
    if (!userAgent || !userAgent.includes('Bitbucket')) {
      this.logger.warn('Webhook request does not appear to be from Bitbucket');
      return false;
    }

    // Additional verification can be implemented here
    return true;
  }

  /**
   * Get webhook delivery status from Bitbucket
   */
  async getWebhookStatus(
    workspace: string,
    repoSlug: string,
    webhookUuid: string,
    accessToken: string,
  ) {
    // This would fetch webhook delivery history from Bitbucket API
    // Implementation depends on specific requirements
    this.logger.log(`Checking webhook status for ${workspace}/${repoSlug}/${webhookUuid}`);
    
    return {
      message: 'Webhook status check not implemented yet',
    };
  }
}
