import { Module, Global } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { KafkaService } from './kafka.service';
import { KafkaProducerService } from './kafka-producer.service';
import { KafkaConsumerService } from './kafka-consumer.service';
import { KafkaHealthIndicator } from './kafka.health';

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    KafkaService,
    KafkaProducerService,
    KafkaConsumerService,
    KafkaHealthIndicator,
  ],
  exports: [
    KafkaService,
    KafkaProducerService,
    KafkaConsumerService,
    KafkaHealthIndicator,
  ],
})
export class KafkaModule {}