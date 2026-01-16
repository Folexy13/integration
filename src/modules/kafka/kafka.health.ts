import { Injectable } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult, HealthCheckError } from '@nestjs/terminus';
import { KafkaService } from './kafka.service';

@Injectable()
export class KafkaHealthIndicator extends HealthIndicator {
  constructor(private readonly kafkaService: KafkaService) {
    super();
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    try {
      // Check if we can get topic metadata
      const metadata = await this.kafkaService.getTopicMetadata();
      
      if (metadata) {
        return this.getStatus(key, true);
      } else {
        throw new HealthCheckError('Kafka check failed', this.getStatus(key, false));
      }
    } catch (error) {
      throw new HealthCheckError('Kafka check failed', this.getStatus(key, false));
    }
  }
}