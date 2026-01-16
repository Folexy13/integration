import { IsString, IsObject, IsOptional } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateWebhookDto {
  @ApiProperty({ description: 'Webhook provider', example: 'github' })
  @IsString()
  provider: string;

  @ApiProperty({ description: 'Webhook payload', type: Object })
  @IsObject()
  payload: any;

  @ApiProperty({ description: 'Webhook signature', example: 'sha256=...' })
  @IsString()
  signature: string;

  @ApiProperty({ description: 'Tenant ID', example: 'tenant-123' })
  @IsString()
  tenantId: string;

  @ApiProperty({ description: 'Additional metadata', required: false })
  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}