import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type IntegrationDocument = Integration & Document;

@Schema({ timestamps: true })
export class Integration {
  @Prop({ required: true, unique: true })
  id: string;

  @Prop({ required: true, index: true })
  tenantId: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true, enum: ['github', 'gitlab', 'jira','bitbucket','jenkins', 'slack', 'servicenow', 'email'] })
  type: string;

  @Prop({ type: Object, required: true })
  config: {
    webhookUrl?: string;
    apiUrl?: string;
    credentials?: {
      token?: string;
      username?: string;
      password?: string;
      apiKey?: string;
    };
    options?: Record<string, any>;
  };

  @Prop({ type: Object })
  mappings: {
    inbound?: Record<string, string>;
    outbound?: Record<string, string>;
  };

  @Prop({ type: [String] })
  enabledEvents: string[];

  @Prop({ default: true })
  active: boolean;

  @Prop({ type: Object })
  metadata: Record<string, any>;

  @Prop()
  lastSyncAt: Date;

  @Prop()
  lastErrorAt: Date;

  @Prop()
  lastError: string;
}

export const IntegrationSchema = SchemaFactory.createForClass(Integration);

// Add indexes
IntegrationSchema.index({ tenantId: 1, type: 1 });
IntegrationSchema.index({ tenantId: 1, active: 1 });