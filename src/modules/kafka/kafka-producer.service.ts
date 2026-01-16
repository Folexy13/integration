import { Injectable } from '@nestjs/common';
import { KafkaService } from './kafka.service';

@Injectable()
export class KafkaProducerService {
  constructor(private readonly kafkaService: KafkaService) {}

  async produce(topic: string, message: any): Promise<void> {
    await this.kafkaService.publish(topic, message);
  }

  /**
   * Publish integration event to Kafka
   */
  async publishIntegrationEvent(event: {
    tenantId: string;
    integrationId: string;
    integrationType: string;
    eventType: string;
    payload: any;
    metadata?: Record<string, any>;
  }): Promise<void> {
    const topic = `integration.${event.integrationType}.${event.eventType}`;
    await this.produce(topic, event);
  }
}