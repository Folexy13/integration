import { Controller, Post, Body, Headers, Param, Logger, UnauthorizedException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiExcludeEndpoint } from '@nestjs/swagger';
import { JiraWebhookService } from './service';

@ApiTags('Jira Webhooks')
@Controller('webhooks/jira')
export class JiraWebhookController {
  private readonly logger = new Logger(JiraWebhookController.name);

  constructor(private readonly jiraWebhookService: JiraWebhookService) {}

  @Post(':tenantId')
  @ApiOperation({ 
    summary: 'Receive Jira webhook events',
    description: 'Endpoint for Jira to send webhook events. This URL should be configured in Jira webhook settings.'
  })
  @ApiParam({ name: 'tenantId', description: 'Tenant identifier' })
  @ApiResponse({ 
    status: 200, 
    description: 'Webhook processed successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        webhookId: { type: 'string' },
        eventType: { type: 'string' },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Webhook verification failed' })
  async receiveWebhook(
    @Param('tenantId') tenantId: string,
    @Headers() headers: any,
    @Body() payload: any,
  ) {
    this.logger.log(`Received Jira webhook for tenant ${tenantId}, event: ${payload.webhookEvent}`);

    try {
      const result = await this.jiraWebhookService.processWebhook(
        tenantId,
        headers,
        payload,
      );

      return result;
    } catch (error) {
      this.logger.error('Failed to process Jira webhook', error);
      
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      
      // Return 200 to prevent Jira from retrying
      return {
        success: false,
        error: error.message,
      };
    }
  }
}
