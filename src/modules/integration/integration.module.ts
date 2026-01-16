import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IntegrationService } from './integration.service';
import { IntegrationController } from './integration.controller';
import { GitHubOAuthController } from './providers/github/oauth/controller';
import { GitHubOAuthService } from './providers/github/oauth/service';
import { GitHubWebhookController } from './providers/github/webhook/controller';
import { GitHubWebhookService } from './providers/github/webhook/service';
import { GitHubAppController } from './providers/github/app/controller';
import { GitHubAppService } from './providers/github/app/service';
import { BitbucketOAuthController } from './providers/bitbucket/oauth/controller';
import { BitbucketOAuthService } from './providers/bitbucket/oauth/service';
import { BitbucketWebhookController } from './providers/bitbucket/webhook/controller';
import { BitbucketWebhookService } from './providers/bitbucket/webhook/service';
import { BitbucketPipelineController } from './providers/bitbucket/pipeline/controller';
import { BitbucketPipelineService } from './providers/bitbucket/pipeline/service';
import { JiraOAuthController } from './workflow/jira/oauth/controller';
import { JiraOAuthService } from './workflow/jira/oauth/service';
import { JiraTicketController } from './workflow/jira/ticket/controller';
import { JiraTicketService } from './workflow/jira/ticket/service';
import { JiraWebhookController } from './workflow/jira/webhook/controller';
import { JiraWebhookService } from './workflow/jira/webhook/service';
import { SlackOAuthController } from './communication/slack/oauth/controller';
import { SlackOAuthService } from './communication/slack/oauth/service';
import { SlackMessagingController } from './communication/slack/messaging/controller';
import { SlackMessagingService } from './communication/slack/messaging/service';
import { SlackWebhookController } from './communication/slack/webhook/controller';
import { SlackWebhookService } from './communication/slack/webhook/service';
import { SCMController } from './scm/scm.controller';
import { Integration, IntegrationSchema } from './schemas/integration.schema';
import { SecurityModule } from '../security/security.module';
import { KafkaModule } from '../kafka/kafka.module';
import { StorageModule } from '../storage/storage.module';
import { AuditModule } from '../audit/audit.module';
import { WebhookIngress, WebhookIngressSchema } from '../webhook/schemas/webhook-ingress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Integration.name, schema: IntegrationSchema },
      { name: WebhookIngress.name, schema: WebhookIngressSchema },
    ]),
    SecurityModule,
    KafkaModule,
    StorageModule,
    AuditModule,
  ],
  controllers: [
    IntegrationController,
    GitHubOAuthController,
    GitHubWebhookController,
    GitHubAppController,
    BitbucketOAuthController,
    BitbucketWebhookController,
    BitbucketPipelineController,
    JiraOAuthController,
    JiraTicketController,
    JiraWebhookController,
    SlackOAuthController,
    SlackMessagingController,
    SlackWebhookController,
    SCMController,
  ],
  providers: [
    IntegrationService, 
    GitHubOAuthService,
    GitHubWebhookService,
    GitHubAppService,
    BitbucketOAuthService,
    BitbucketWebhookService,
    BitbucketPipelineService,
    JiraOAuthService,
    JiraTicketService,
    JiraWebhookService,
    SlackOAuthService,
    SlackMessagingService,
    SlackWebhookService,
  ],
  exports: [
    IntegrationService, 
    GitHubOAuthService,
    GitHubWebhookService,
    GitHubAppService,
    BitbucketOAuthService,
    BitbucketWebhookService,
    BitbucketPipelineService,
    JiraOAuthService,
    JiraTicketService,
    JiraWebhookService,
    SlackOAuthService,
    SlackMessagingService,
    SlackWebhookService,
  ],
})
export class IntegrationModule {}