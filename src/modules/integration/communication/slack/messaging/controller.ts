import { Controller, Post, Get, Put, Delete, Body, Headers, Query, BadRequestException, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiHeader, ApiQuery } from '@nestjs/swagger';
import { SlackMessagingService, SendMessageDto, UpdateMessageDto, DeleteMessageDto, AddReactionDto } from './service';

@ApiTags('Slack Messaging')
@Controller('integrations/slack/messages')
export class SlackMessagingController {
  private readonly logger = new Logger(SlackMessagingController.name);

  constructor(private readonly slackMessagingService: SlackMessagingService) {}

  /**
   * Send a message to a Slack channel
   */
  @Post()
  @ApiOperation({ 
    summary: 'Send message to Slack channel',
    description: 'Sends a message to a Slack channel or direct message. Supports text, blocks, attachments, and threading.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Message sent successfully' })
  async sendMessage(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() messageData: SendMessageDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    return this.slackMessagingService.sendMessage(userId, tenantId, messageData);
  }

  /**
   * Update an existing message
   */
  @Put()
  @ApiOperation({ 
    summary: 'Update Slack message',
    description: 'Updates an existing Slack message by its timestamp.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Message updated successfully' })
  async updateMessage(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() updateData: UpdateMessageDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    return this.slackMessagingService.updateMessage(userId, tenantId, updateData);
  }

  /**
   * Delete a message
   */
  @Delete()
  @ApiOperation({ 
    summary: 'Delete Slack message',
    description: 'Deletes a Slack message by its timestamp.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Message deleted successfully' })
  async deleteMessage(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() deleteData: DeleteMessageDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    return this.slackMessagingService.deleteMessage(userId, tenantId, deleteData);
  }

  /**
   * Get list of channels
   */
  @Get('channels')
  @ApiOperation({ 
    summary: 'Get Slack channels',
    description: 'Retrieves list of all channels the bot has access to.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiQuery({ name: 'excludeArchived', required: false, type: Boolean })
  @ApiResponse({ status: 200, description: 'Channels retrieved successfully' })
  async getChannels(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Query('excludeArchived') excludeArchived?: boolean,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    return this.slackMessagingService.getChannels(userId, tenantId, excludeArchived !== false);
  }

  /**
   * Get channel history
   */
  @Get('channels/:channel/history')
  @ApiOperation({ 
    summary: 'Get channel message history',
    description: 'Retrieves message history from a specific channel.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'oldest', required: false, type: String })
  @ApiQuery({ name: 'latest', required: false, type: String })
  @ApiResponse({ status: 200, description: 'Channel history retrieved successfully' })
  async getChannelHistory(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Query('channel') channel: string,
    @Query('limit') limit?: number,
    @Query('oldest') oldest?: string,
    @Query('latest') latest?: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    if (!channel) {
      throw new BadRequestException('Channel ID is required');
    }

    return this.slackMessagingService.getChannelHistory(
      userId, 
      tenantId, 
      channel, 
      limit || 100,
      oldest,
      latest,
    );
  }

  /**
   * Get users list
   */
  @Get('users')
  @ApiOperation({ 
    summary: 'Get Slack workspace users',
    description: 'Retrieves list of all users in the Slack workspace.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Users retrieved successfully' })
  async getUsers(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    return this.slackMessagingService.getUsers(userId, tenantId);
  }

  /**
   * Add reaction to a message
   */
  @Post('reactions')
  @ApiOperation({ 
    summary: 'Add reaction to message',
    description: 'Adds an emoji reaction to a Slack message.',
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Reaction added successfully' })
  async addReaction(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() reactionData: AddReactionDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Tenant ID and User ID are required');
    }

    return this.slackMessagingService.addReaction(userId, tenantId, reactionData);
  }
}
