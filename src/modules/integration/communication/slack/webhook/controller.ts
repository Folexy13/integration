import { Controller, Post, Body, Headers, Param, Logger, RawBodyRequest, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam } from '@nestjs/swagger';
import { Request } from 'express';
import { SlackWebhookService } from './service';

@ApiTags('Slack Webhooks')
@Controller('webhooks/slack')
export class SlackWebhookController {
  private readonly logger = new Logger(SlackWebhookController.name);

  constructor(private readonly slackWebhookService: SlackWebhookService) {}

  /**
   * Receive webhooks from Slack Events API
   */
  @Post(':tenantId')
  @ApiOperation({ 
    summary: 'Receive Slack webhooks',
    description: 'Endpoint for receiving webhook events from Slack Events API. Handles URL verification, event processing, and signature validation.',
  })
  @ApiParam({ name: 'tenantId', description: 'Tenant ID' })
  @ApiResponse({ 
    status: 200, 
    description: 'Webhook received and processed successfully',
  })
  async receiveWebhook(
    @Param('tenantId') tenantId: string,
    @Headers() headers: any,
    @Body() payload: any,
    @Req() req: RawBodyRequest<Request>,
  ) {
    this.logger.log(`Received Slack webhook for tenant ${tenantId}, event type: ${payload.type || payload.event?.type}`);

    try {
      const result = await this.slackWebhookService.processWebhook(tenantId, headers, payload);
      return result;
    } catch (error) {
      this.logger.error(`Failed to process Slack webhook: ${error.message}`, error.stack);
      throw error;
    }
  }
}
