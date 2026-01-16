import { Injectable } from '@nestjs/common';
import { register, Counter, Histogram, Gauge } from 'prom-client';

@Injectable()
export class MetricsService {
  private webhookCounter: Counter<string>;
  private webhookDuration: Histogram<string>;
  private activeConnections: Gauge<string>;
  private kafkaLag: Gauge<string>;

  constructor() {
    // Clear default metrics
    register.clear();

    // Webhook metrics
    this.webhookCounter = new Counter({
      name: 'hayrok_webhooks_total',
      help: 'Total number of webhooks received',
      labelNames: ['provider', 'tenant', 'status'],
    });

    this.webhookDuration = new Histogram({
      name: 'hayrok_webhook_duration_seconds',
      help: 'Webhook processing duration in seconds',
      labelNames: ['provider', 'tenant'],
      buckets: [0.1, 0.5, 1, 2, 5, 10],
    });

    // Connection metrics
    this.activeConnections = new Gauge({
      name: 'hayrok_active_connections',
      help: 'Number of active connections',
      labelNames: ['service'],
    });

    // Kafka metrics
    this.kafkaLag = new Gauge({
      name: 'hayrok_kafka_consumer_lag',
      help: 'Kafka consumer lag',
      labelNames: ['topic', 'partition', 'group'],
    });

    register.registerMetric(this.webhookCounter);
    register.registerMetric(this.webhookDuration);
    register.registerMetric(this.activeConnections);
    register.registerMetric(this.kafkaLag);
  }

  incrementWebhook(provider: string, tenant: string, status: string) {
    this.webhookCounter.inc({ provider, tenant, status });
  }

  recordWebhookDuration(provider: string, tenant: string, duration: number) {
    this.webhookDuration.observe({ provider, tenant }, duration);
  }

  setActiveConnections(service: string, count: number) {
    this.activeConnections.set({ service }, count);
  }

  setKafkaLag(topic: string, partition: string, group: string, lag: number) {
    this.kafkaLag.set({ topic, partition, group }, lag);
  }

  async getMetrics(): Promise<string> {
    return register.metrics();
  }
}