import { Injectable, Logger, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import axios from 'axios';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { SlackOAuthService } from '../oauth/service';
import { AuditService } from '@/modules/audit/audit.service';

export interface SendMessageDto {
  channel: string; // Channel ID or name
  text?: string;
  blocks?: any[]; // Slack Block Kit blocks
  attachments?: any[];
  thread_ts?: string; // Reply to thread
  reply_broadcast?: boolean;
  unfurl_links?: boolean;
  unfurl_media?: boolean;
}

export interface UpdateMessageDto {
  channel: string;
  ts: string; // Message timestamp
  text?: string;
  blocks?: any[];
  attachments?: any[];
}

export interface DeleteMessageDto {
  channel: string;
  ts: string; // Message timestamp
}

export interface AddReactionDto {
  channel: string;
  timestamp: string;
  name: string; // Emoji name (without colons)
}

export interface UploadFileDto {
  channels?: string[]; // Channel IDs
  content?: string; // File content
  file?: Buffer; // File buffer
  filename?: string;
  filetype?: string;
  initial_comment?: string;
  thread_ts?: string;
  title?: string;
}

@Injectable()
export class SlackMessagingService {
  private readonly logger = new Logger(SlackMessagingService.name);

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly slackOAuthService: SlackOAuthService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Send a message to a channel or user
   */
  async sendMessage(userId: string, tenantId: string, messageData: SendMessageDto) {
    const { botToken, integration } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.post(
        'https://slack.com/api/chat.postMessage',
        messageData,
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
            'Content-Type': 'application/json',
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'slack.message.sent',
        resource: 'slack_message',
        resourceId: response.data.ts,
        metadata: {
          integrationId: integration.id,
          channel: messageData.channel,
          hasBlocks: !!messageData.blocks,
          hasAttachments: !!messageData.attachments,
          isThreadReply: !!messageData.thread_ts,
        },
      });

      this.logger.log(`Message sent to Slack channel ${messageData.channel} by user ${userId}`);

      return {
        success: true,
        message: response.data.message,
        channel: response.data.channel,
        ts: response.data.ts,
      };
    } catch (error) {
      this.logger.error('Failed to send Slack message', error);
      throw new BadRequestException(`Failed to send message: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Update an existing message
   */
  async updateMessage(userId: string, tenantId: string, updateData: UpdateMessageDto) {
    const { botToken, integration } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.post(
        'https://slack.com/api/chat.update',
        updateData,
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
            'Content-Type': 'application/json',
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'slack.message.updated',
        resource: 'slack_message',
        resourceId: updateData.ts,
        metadata: {
          integrationId: integration.id,
          channel: updateData.channel,
        },
      });

      this.logger.log(`Message ${updateData.ts} updated in channel ${updateData.channel}`);

      return {
        success: true,
        message: response.data.message,
        channel: response.data.channel,
        ts: response.data.ts,
      };
    } catch (error) {
      this.logger.error('Failed to update Slack message', error);
      throw new BadRequestException(`Failed to update message: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Delete a message
   */
  async deleteMessage(userId: string, tenantId: string, deleteData: DeleteMessageDto) {
    const { botToken, integration } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.post(
        'https://slack.com/api/chat.delete',
        deleteData,
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
            'Content-Type': 'application/json',
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'slack.message.deleted',
        resource: 'slack_message',
        resourceId: deleteData.ts,
        metadata: {
          integrationId: integration.id,
          channel: deleteData.channel,
        },
      });

      this.logger.log(`Message ${deleteData.ts} deleted from channel ${deleteData.channel}`);

      return {
        success: true,
        channel: response.data.channel,
        ts: response.data.ts,
      };
    } catch (error) {
      this.logger.error('Failed to delete Slack message', error);
      throw new BadRequestException(`Failed to delete message: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Get channel list
   */
  async getChannels(userId: string, tenantId: string, excludeArchived = true) {
    const { botToken } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        'https://slack.com/api/conversations.list',
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
          },
          params: {
            exclude_archived: excludeArchived,
            types: 'public_channel,private_channel',
            limit: 1000,
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      return {
        success: true,
        channels: response.data.channels.map((ch: any) => ({
          id: ch.id,
          name: ch.name,
          isChannel: ch.is_channel,
          isPrivate: ch.is_private,
          isArchived: ch.is_archived,
          isMember: ch.is_member,
          numMembers: ch.num_members,
          topic: ch.topic?.value,
          purpose: ch.purpose?.value,
          created: ch.created,
        })),
      };
    } catch (error) {
      this.logger.error('Failed to get Slack channels', error);
      throw new BadRequestException(`Failed to get channels: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Get channel history
   */
  async getChannelHistory(userId: string, tenantId: string, channel: string, limit = 100, oldest?: string, latest?: string) {
    const { botToken } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        'https://slack.com/api/conversations.history',
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
          },
          params: {
            channel,
            limit,
            oldest,
            latest,
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      return {
        success: true,
        messages: response.data.messages,
        hasMore: response.data.has_more,
        pinCount: response.data.pin_count,
      };
    } catch (error) {
      this.logger.error('Failed to get channel history', error);
      throw new BadRequestException(`Failed to get channel history: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Get users list
   */
  async getUsers(userId: string, tenantId: string) {
    const { botToken } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        'https://slack.com/api/users.list',
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      return {
        success: true,
        users: response.data.members.map((user: any) => ({
          id: user.id,
          name: user.name,
          realName: user.real_name,
          displayName: user.profile?.display_name,
          email: user.profile?.email,
          isBot: user.is_bot,
          isAdmin: user.is_admin,
          isOwner: user.is_owner,
          deleted: user.deleted,
          avatar: user.profile?.image_192,
          timezone: user.tz,
        })),
      };
    } catch (error) {
      this.logger.error('Failed to get Slack users', error);
      throw new BadRequestException(`Failed to get users: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Add reaction to a message
   */
  async addReaction(userId: string, tenantId: string, reactionData: AddReactionDto) {
    const { botToken, integration } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.post(
        'https://slack.com/api/reactions.add',
        {
          channel: reactionData.channel,
          timestamp: reactionData.timestamp,
          name: reactionData.name,
        },
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
            'Content-Type': 'application/json',
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'slack.reaction.added',
        resource: 'slack_reaction',
        resourceId: reactionData.timestamp,
        metadata: {
          integrationId: integration.id,
          channel: reactionData.channel,
          reaction: reactionData.name,
        },
      });

      return {
        success: true,
      };
    } catch (error) {
      this.logger.error('Failed to add reaction', error);
      throw new BadRequestException(`Failed to add reaction: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Upload file to Slack
   */
  async uploadFile(userId: string, tenantId: string, fileData: UploadFileDto) {
    const { botToken, integration } = await this.getAuthContext(userId, tenantId);

    try {
      const formData = new FormData();
      
      if (fileData.channels) {
        formData.append('channels', fileData.channels.join(','));
      }
      if (fileData.content) {
        formData.append('content', fileData.content);
      }
      if (fileData.file) {
        formData.append('file', new Blob([new Uint8Array(fileData.file)]), fileData.filename || 'file');
      }
      if (fileData.filename) {
        formData.append('filename', fileData.filename);
      }
      if (fileData.filetype) {
        formData.append('filetype', fileData.filetype);
      }
      if (fileData.initial_comment) {
        formData.append('initial_comment', fileData.initial_comment);
      }
      if (fileData.thread_ts) {
        formData.append('thread_ts', fileData.thread_ts);
      }
      if (fileData.title) {
        formData.append('title', fileData.title);
      }

      const response = await axios.post(
        'https://slack.com/api/files.upload',
        formData,
        {
          headers: {
            Authorization: `Bearer ${botToken}`,
          },
        },
      );

      if (!response.data.ok) {
        throw new BadRequestException(`Slack API error: ${response.data.error}`);
      }

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'slack.file.uploaded',
        resource: 'slack_file',
        resourceId: response.data.file.id,
        metadata: {
          integrationId: integration.id,
          channels: fileData.channels,
          filename: fileData.filename,
        },
      });

      return {
        success: true,
        file: response.data.file,
      };
    } catch (error) {
      this.logger.error('Failed to upload file', error);
      throw new BadRequestException(`Failed to upload file: ${error.response?.data?.error || error.message}`);
    }
  }

  /**
   * Get authentication context (bot token, integration)
   */
  private async getAuthContext(userId: string, tenantId: string) {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'slack',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new UnauthorizedException('Slack integration not found. Please connect your Slack workspace first.');
    }

    const botToken = await this.slackOAuthService.getBotAccessToken(userId, tenantId);

    return { botToken, integration };
  }
}
