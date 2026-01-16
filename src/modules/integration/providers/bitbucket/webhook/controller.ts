import {
  Controller,
  Post,
  Body,
  Headers,
  Param,
  BadRequestException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiResponse, ApiHeader } from '@nestjs/swagger';
import { BitbucketWebhookService } from './service';

@ApiTags('Bitbucket Webhooks')
@Controller('webhooks/bitbucket')
export class BitbucketWebhookController {
  private readonly logger = new Logger(BitbucketWebhookController.name);

  constructor(private readonly bitbucketWebhookService: BitbucketWebhookService) {}

  /**
   * Receive webhook events from Bitbucket
   */
  @Post(':tenantId')
  @ApiOperation({ 
    summary: 'Receive Bitbucket webhook events',
    description: 'Endpoint for receiving webhook events from Bitbucket repositories'
  })
  @ApiParam({ 
    name: 'tenantId', 
    description: 'Tenant identifier',
    example: 'tenant-123'
  })
  @ApiHeader({ 
    name: 'x-event-key', 
    description: 'Bitbucket event type',
    example: 'repo:push',
    required: true
  })
  @ApiHeader({ 
    name: 'x-request-uuid', 
    description: 'Unique request identifier from Bitbucket',
    required: false
  })
  @ApiHeader({ 
    name: 'x-hook-uuid', 
    description: 'Webhook UUID',
    required: false
  })
  @ApiResponse({ 
    status: 200, 
    description: 'Webhook processed successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' }
      }
    }
  })
  @ApiResponse({ 
    status: 400, 
    description: 'Invalid webhook payload' 
  })
  @ApiResponse({ 
    status: 401, 
    description: 'Webhook verification failed' 
  })
  async handleWebhook(
    @Param('tenantId') tenantId: string,
    @Body() payload: any,
    @Headers() headers: any,
  ) {
    this.logger.log(`Received Bitbucket webhook for tenant ${tenantId}`);

    if (!tenantId) {
      throw new BadRequestException('Missing tenant ID in webhook URL');
    }

    const eventType = headers['x-event-key'];
    if (!eventType) {
      throw new BadRequestException('Missing x-event-key header');
    }

    // Verify webhook authenticity
    const isValid = await this.bitbucketWebhookService.verifyWebhook(headers, payload);
    if (!isValid) {
      this.logger.warn(`Webhook verification failed for tenant ${tenantId}`);
      throw new UnauthorizedException('Webhook verification failed');
    }

    // Process the webhook
    try {
      const result = await this.bitbucketWebhookService.processWebhook(
        tenantId,
        payload,
        headers,
      );

      return result;
    } catch (error) {
      this.logger.error(`Failed to process Bitbucket webhook for tenant ${tenantId}`, error);
      throw error;
    }
  }

  /**
   * Health check endpoint for webhook
   */
  @Post(':tenantId/ping')
  @ApiOperation({ 
    summary: 'Webhook health check',
    description: 'Test endpoint to verify webhook connectivity'
  })
  @ApiParam({ name: 'tenantId', description: 'Tenant identifier' })
  @ApiResponse({ 
    status: 200, 
    description: 'Webhook endpoint is healthy',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        timestamp: { type: 'string' }
      }
    }
  })
  async ping(@Param('tenantId') tenantId: string) {
    this.logger.log(`Webhook ping received for tenant ${tenantId}`);
    
    return {
      success: true,
      message: 'Bitbucket webhook endpoint is operational',
      timestamp: new Date().toISOString(),
    };
  }
}
