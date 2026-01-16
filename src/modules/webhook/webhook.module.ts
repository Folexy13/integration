import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WebhookController } from './webhook.controller';
import { WebhookService } from './webhook.service';
import { WebhookIngress, WebhookIngressSchema } from './schemas/webhook-ingress.schema';
import { Integration, IntegrationSchema } from '../integration/schemas/integration.schema';
import { KafkaModule } from '../kafka/kafka.module';
import { SecurityModule } from '../security/security.module';
import { AuditModule } from '../audit/audit.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: WebhookIngress.name, schema: WebhookIngressSchema },
      { name: Integration.name, schema: IntegrationSchema },
    ]),
    KafkaModule,
    SecurityModule,
    AuditModule,
    StorageModule,
  ],
  controllers: [WebhookController],
  providers: [WebhookService],
  exports: [WebhookService],
})
export class WebhookModule {}