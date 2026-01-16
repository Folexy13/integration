import { Module } from '@nestjs/common';
import { ConnectorService } from './connector.service';
import { IntegrationModule } from '../integration/integration.module';
import { KafkaModule } from '../kafka/kafka.module';

@Module({
  imports: [IntegrationModule, KafkaModule],
  providers: [ConnectorService],
  exports: [ConnectorService],
})
export class ConnectorModule {}