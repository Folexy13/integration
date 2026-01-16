import { Injectable, OnModuleInit } from '@nestjs/common';
import { KafkaService } from './kafka.service';

@Injectable()
export class KafkaConsumerService implements OnModuleInit {
  constructor(private readonly kafkaService: KafkaService) {}

  async onModuleInit() {
    // Initialize consumers here if needed
  }

  async consume(topics: string[], groupId: string, handler: (message: any) => Promise<void>): Promise<void> {
    await this.kafkaService.subscribe(topics, groupId, handler);
  }
}