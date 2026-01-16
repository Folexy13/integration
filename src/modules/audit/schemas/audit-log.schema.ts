import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type AuditLogDocument = AuditLog & Document;

@Schema({ timestamps: true, collection: 'audit_logs' })
export class AuditLog {
  @Prop({ required: true, index: true })
  tenantId: string;

  @Prop({ required: true, index: true })
  action: string;

  @Prop({ required: true })
  resource: string;

  @Prop({ index: true })
  resourceId: string;

  @Prop({ index: true })
  correlationId: string;

  @Prop()
  userId: string;

  @Prop()
  userEmail: string;

  @Prop()
  ipAddress: string;

  @Prop()
  userAgent: string;

  @Prop({ type: Object })
  metadata: Record<string, any>;

  @Prop()
  error: string;

  @Prop({ default: 'success', enum: ['success', 'failure'] })
  status: string;

  @Prop({ required: true, default: Date.now })
  timestamp: Date;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);

// Add indexes
AuditLogSchema.index({ tenantId: 1, timestamp: -1 });
AuditLogSchema.index({ correlationId: 1 });
AuditLogSchema.index({ userId: 1, timestamp: -1 });