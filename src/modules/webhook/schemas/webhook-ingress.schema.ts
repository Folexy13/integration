import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type WebhookIngressDocument = WebhookIngress & Document;

@Schema({ timestamps: true, collection: 'webhook_ingress' })
export class WebhookIngress {
  @Prop({ required: true, unique: true, index: true })
  id: string;

  @Prop({ required: true, index: true })
  tenantId: string;

  @Prop({ required: true, index: true })
  provider: string;

  @Prop({ type: Object })
  payload: {
    s3Key: string;
    size: number;
    contentType: string;
  };

  @Prop()
  signature: string;

  @Prop({ type: Object })
  metadata: Record<string, any>;

  @Prop({ required: true, index: true })
  receivedAt: Date;

  @Prop()
  processedAt: Date;

  @Prop({ required: true })
  correlationId: string;

  @Prop({ 
    required: true, 
    enum: ['received', 'processing', 'processed', 'failed'],
    default: 'received',
    index: true
  })
  status: string;

  @Prop()
  error: string;

  @Prop({ index: true })
  payloadHash: string;

  @Prop()
  retryCount: number;

  @Prop()
  lastRetryAt: Date;
}

export const WebhookIngressSchema = SchemaFactory.createForClass(WebhookIngress);

// Add indexes
WebhookIngressSchema.index({ tenantId: 1, provider: 1, receivedAt: -1 });
WebhookIngressSchema.index({ correlationId: 1 });
WebhookIngressSchema.index({ payloadHash: 1, receivedAt: -1 });