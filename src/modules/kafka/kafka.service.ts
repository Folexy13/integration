import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, Producer, Consumer, Admin, KafkaConfig, logLevel } from 'kafkajs';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class KafkaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaService.name);
  private kafka: Kafka;
  private producer: Producer;
  private consumers: Map<string, Consumer> = new Map();
  private admin: Admin;
  private readonly topics: Record<string, string>;

  constructor(private readonly configService: ConfigService) {
    const kafkaConfig: KafkaConfig = {
      clientId: this.configService.get<string>('kafka.clientId', 'hayrok-integration-services'),
      brokers: this.configService.get<string[]>('kafka.brokers', ['localhost:9092']),
      ssl: this.configService.get<boolean>('kafka.ssl', false),
      sasl: this.configService.get('kafka.sasl'),
      logLevel: logLevel.INFO,
      retry: {
        initialRetryTime: 100,
        retries: 8,
      },
    };

    this.kafka = new Kafka(kafkaConfig);
    this.producer = this.kafka.producer({
      idempotent: true,
      maxInFlightRequests: 5,
      transactionalId: `${kafkaConfig.clientId}-producer`,
    });
    this.admin = this.kafka.admin();
    this.topics = this.configService.get<Record<string, string>>('kafka.topics', {
      scanCreated: 'scan.created',
      findingValidated: 'finding.validated',
      scoreUpdated: 'score.updated',
      riskUpdated: 'risk.updated',
      reportReady: 'report.ready',
      scaIngested: 'sca.ingested',
      integrationInbound: 'integration.inbound',
      integrationOutbound: 'integration.outbound',
      integrationEvent: 'integration.event',
      integrationUpdated: 'integration.updated',
      dlq: 'integration.dlq',
      retry1m: 'integration.retry.1m',
      retry5m: 'integration.retry.5m',
      retry30m: 'integration.retry.30m',
    });
  }

  async onModuleInit() {
    try {
      await this.producer.connect();
      await this.admin.connect();
      await this.createTopics();
      this.logger.log('Kafka service initialized successfully');
    } catch (error) {
      this.logger.error('Failed to initialize Kafka service', error);
      throw error;
    }
  }

  async onModuleDestroy() {
    try {
      await this.producer.disconnect();
      await this.admin.disconnect();
      
      for (const [groupId, consumer] of this.consumers) {
        await consumer.disconnect();
      }
      
      this.logger.log('Kafka service disconnected successfully');
    } catch (error) {
      this.logger.error('Error disconnecting Kafka service', error);
    }
  }

  private async createTopics() {
    const topicConfigs = Object.values(this.topics).map(topic => ({
      topic,
      numPartitions: 3,
      replicationFactor: 1,
      configEntries: [
        { name: 'retention.ms', value: '604800000' }, // 7 days
        { name: 'compression.type', value: 'gzip' },
      ],
    }));

    try {
      const existingTopics = await this.admin.listTopics();
      const topicsToCreate = topicConfigs.filter(
        config => !existingTopics.includes(config.topic)
      );

      if (topicsToCreate.length > 0) {
        await this.admin.createTopics({
          topics: topicsToCreate,
          waitForLeaders: true,
        });
        this.logger.log(`Created ${topicsToCreate.length} Kafka topics`);
      }
    } catch (error) {
      this.logger.error('Error creating Kafka topics', error);
    }
  }

  async publish(
    topic: string,
    message: any,
    key?: string,
    headers?: Record<string, string>,
  ): Promise<void> {
    const topicName = this.topics[topic] || topic;
    const messageKey = key || uuidv4();
    
    try {
      await this.producer.send({
        topic: topicName,
        messages: [
          {
            key: messageKey,
            value: JSON.stringify(message),
            headers: {
              ...headers,
              'correlation-id': message.correlationId || uuidv4(),
              'tenant-id': message.tenantId,
              'timestamp': new Date().toISOString(),
            },
          },
        ],
      });

      this.logger.debug(`Published message to ${topicName} with key ${messageKey}`);
    } catch (error) {
      this.logger.error(`Failed to publish message to ${topicName}`, error);
      throw error;
    }
  }

  async publishBatch(
    topic: string,
    messages: Array<{ key?: string; value: any; headers?: Record<string, string> }>,
  ): Promise<void> {
    const topicName = this.topics[topic] || topic;
    
    try {
      const kafkaMessages = messages.map(msg => ({
        key: msg.key || uuidv4(),
        value: JSON.stringify(msg.value),
        headers: {
          ...msg.headers,
          'correlation-id': msg.value.correlationId || uuidv4(),
          'tenant-id': msg.value.tenantId,
          'timestamp': new Date().toISOString(),
        },
      }));

      await this.producer.send({
        topic: topicName,
        messages: kafkaMessages,
      });

      this.logger.debug(`Published ${messages.length} messages to ${topicName}`);
    } catch (error) {
      this.logger.error(`Failed to publish batch to ${topicName}`, error);
      throw error;
    }
  }

  async subscribe(
    topics: string[],
    groupId: string,
    handler: (message: any) => Promise<void>,
    options?: {
      fromBeginning?: boolean;
      autoCommit?: boolean;
    },
  ): Promise<void> {
    const consumer = this.kafka.consumer({
      groupId,
      sessionTimeout: 30000,
      heartbeatInterval: 3000,
      maxBytesPerPartition: 1048576, // 1MB
      ...options,
    });

    await consumer.connect();
    
    const topicNames = topics.map(t => this.topics[t] || t);
    await consumer.subscribe({
      topics: topicNames,
      fromBeginning: options?.fromBeginning ?? false,
    });

    await consumer.run({
      autoCommit: options?.autoCommit ?? true,
      eachMessage: async ({ topic, partition, message }) => {
        try {
          const value = JSON.parse(message.value?.toString() || '{}');
          const headers = Object.entries(message.headers || {}).reduce(
            (acc, [key, value]) => ({
              ...acc,
              [key]: value?.toString(),
            }),
            {},
          );

          await handler({
            topic,
            partition,
            offset: message.offset,
            key: message.key?.toString(),
            value,
            headers,
            timestamp: message.timestamp,
          });

          this.logger.debug(
            `Processed message from ${topic}:${partition}:${message.offset}`,
          );
        } catch (error) {
          this.logger.error(
            `Error processing message from ${topic}:${partition}:${message.offset}`,
            error,
          );
          
          // Send to DLQ
          await this.sendToDLQ(topic, message, error);
        }
      },
    });

    this.consumers.set(groupId, consumer);
    this.logger.log(`Subscribed to topics: ${topicNames.join(', ')} with group ${groupId}`);
  }

  private async sendToDLQ(topic: string, message: any, error: any): Promise<void> {
    try {
      await this.publish(
        'dlq',
        {
          originalTopic: topic,
          originalMessage: {
            key: message.key?.toString(),
            value: message.value?.toString(),
            headers: message.headers,
            timestamp: message.timestamp,
          },
          error: {
            message: error.message,
            stack: error.stack,
          },
          failedAt: new Date().toISOString(),
        },
        message.key?.toString(),
      );
    } catch (dlqError) {
      this.logger.error('Failed to send message to DLQ', dlqError);
    }
  }

  async getConsumerGroups(): Promise<any[]> {
    try {
      const groups = await this.admin.listGroups();
      return groups.groups;
    } catch (error) {
      this.logger.error('Failed to list consumer groups', error);
      return [];
    }
  }

  async getTopicMetadata(topics?: string[]): Promise<any> {
    try {
      const metadata = topics
        ? await this.admin.fetchTopicMetadata({ topics })
        : await this.admin.fetchTopicMetadata();
      return metadata;
    } catch (error) {
      this.logger.error('Failed to fetch topic metadata', error);
      return null;
    }
  }

  async deleteConsumerGroup(groupId: string): Promise<void> {
    try {
      await this.admin.deleteGroups([groupId]);
      this.logger.log(`Deleted consumer group: ${groupId}`);
    } catch (error) {
      this.logger.error(`Failed to delete consumer group: ${groupId}`, error);
      throw error;
    }
  }

  async resetConsumerOffset(
    groupId: string,
    topic: string,
    partition: number,
    offset: string,
  ): Promise<void> {
    try {
      await this.admin.setOffsets({
        groupId,
        topic,
        partitions: [{ partition, offset }],
      });
      this.logger.log(`Reset offset for ${groupId}:${topic}:${partition} to ${offset}`);
    } catch (error) {
      this.logger.error('Failed to reset consumer offset', error);
      throw error;
    }
  }
}