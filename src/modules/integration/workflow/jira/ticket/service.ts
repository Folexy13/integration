import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import axios from 'axios';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { JiraOAuthService } from '../oauth/service';
import { AuditService } from '@/modules/audit/audit.service';

export interface JiraProject {
  id: string;
  key: string;
  name: string;
  projectTypeKey: string;
  simplified: boolean;
  style: string;
  isPrivate: boolean;
  avatarUrls: Record<string, string>;
}

export interface JiraIssueType {
  id: string;
  name: string;
  description: string;
  iconUrl: string;
  subtask: boolean;
}

export interface JiraPriority {
  id: string;
  name: string;
  iconUrl: string;
}

export interface JiraUser {
  accountId: string;
  displayName: string;
  emailAddress?: string;
  avatarUrls: Record<string, string>;
  active: boolean;
}

export interface CreateIssueDto {
  projectKey: string;
  summary: string;
  description?: string;
  issueType: string; // e.g., 'Task', 'Bug', 'Story'
  priority?: string; // e.g., 'High', 'Medium', 'Low'
  assigneeAccountId?: string;
  labels?: string[];
  components?: string[];
  parentKey?: string; // For subtasks
  customFields?: Record<string, any>;
}

export interface UpdateIssueDto {
  summary?: string;
  description?: string;
  priority?: string;
  assigneeAccountId?: string;
  statusId?: string;
  labels?: string[];
  components?: string[];
  customFields?: Record<string, any>;
}

export interface TransitionIssueDto {
  transitionId: string;
  comment?: string;
  resolution?: string;
}

export interface AddCommentDto {
  body: string;
  visibility?: {
    type: 'role' | 'group';
    value: string;
  };
}

export interface SearchIssuesDto {
  jql: string;
  startAt?: number;
  maxResults?: number;
  fields?: string[];
  expand?: string[];
}

@Injectable()
export class JiraTicketService {
  private readonly logger = new Logger(JiraTicketService.name);

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly jiraOAuthService: JiraOAuthService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Get all projects accessible to the user
   */
  async getProjects(userId: string, tenantId: string): Promise<JiraProject[]> {
    const { accessToken, cloudId } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/project`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      this.logger.log(`Retrieved ${response.data.length} projects for user ${userId}`);
      return response.data;
    } catch (error) {
      this.logger.error('Failed to fetch Jira projects', error);
      throw new BadRequestException(`Failed to fetch projects: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Get issue types for a project
   */
  async getIssueTypes(userId: string, tenantId: string, projectKey: string): Promise<JiraIssueType[]> {
    const { accessToken, cloudId } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/project/${projectKey}/statuses`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      // Extract unique issue types
      const issueTypes: JiraIssueType[] = [];
      const seenIds = new Set<string>();

      for (const status of response.data) {
        if (status.issueTypes) {
          for (const issueType of status.issueTypes) {
            if (!seenIds.has(issueType.id)) {
              issueTypes.push({
                id: issueType.id,
                name: issueType.name,
                description: issueType.description || '',
                iconUrl: issueType.iconUrl,
                subtask: issueType.subtask || false,
              });
              seenIds.add(issueType.id);
            }
          }
        }
      }

      return issueTypes;
    } catch (error) {
      this.logger.error(`Failed to fetch issue types for project ${projectKey}`, error);
      throw new BadRequestException(`Failed to fetch issue types: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Get priorities
   */
  async getPriorities(userId: string, tenantId: string): Promise<JiraPriority[]> {
    const { accessToken, cloudId } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/priority`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      return response.data;
    } catch (error) {
      this.logger.error('Failed to fetch priorities', error);
      throw new BadRequestException(`Failed to fetch priorities: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Create a new Jira issue
   */
  async createIssue(userId: string, tenantId: string, issueData: CreateIssueDto) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    // Build issue payload
    const payload: any = {
      fields: {
        project: {
          key: issueData.projectKey,
        },
        summary: issueData.summary,
        issuetype: {
          name: issueData.issueType,
        },
      },
    };

    // Add optional fields
    if (issueData.description) {
      payload.fields.description = {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: issueData.description,
              },
            ],
          },
        ],
      };
    }

    if (issueData.priority) {
      payload.fields.priority = { name: issueData.priority };
    }

    if (issueData.assigneeAccountId) {
      payload.fields.assignee = { accountId: issueData.assigneeAccountId };
    }

    if (issueData.labels && issueData.labels.length > 0) {
      payload.fields.labels = issueData.labels;
    }

    if (issueData.components && issueData.components.length > 0) {
      payload.fields.components = issueData.components.map(name => ({ name }));
    }

    if (issueData.parentKey) {
      payload.fields.parent = { key: issueData.parentKey };
    }

    // Add custom fields
    if (issueData.customFields) {
      Object.assign(payload.fields, issueData.customFields);
    }

    try {
      const response = await axios.post(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      const createdIssue = response.data;

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'jira.issue.created',
        resource: 'jira_issue',
        resourceId: createdIssue.key,
        metadata: {
          integrationId: integration.id,
          projectKey: issueData.projectKey,
          issueType: issueData.issueType,
          summary: issueData.summary,
        },
      });

      this.logger.log(`Issue ${createdIssue.key} created successfully by user ${userId}`);

      return {
        success: true,
        issue: {
          id: createdIssue.id,
          key: createdIssue.key,
          self: createdIssue.self,
          url: `${integration.metadata.siteUrl}/browse/${createdIssue.key}`,
        },
      };
    } catch (error) {
      this.logger.error('Failed to create Jira issue', error);
      throw new BadRequestException(
        `Failed to create issue: ${error.response?.data?.errors ? JSON.stringify(error.response.data.errors) : error.response?.data?.errorMessages?.[0] || error.message}`
      );
    }
  }

  /**
   * Get issue details
   */
  async getIssue(userId: string, tenantId: string, issueKey: string) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
          params: {
            expand: 'renderedFields,names,schema,transitions,changelog',
          },
        },
      );

      const issue = response.data;

      return {
        id: issue.id,
        key: issue.key,
        self: issue.self,
        url: `${integration.metadata.siteUrl}/browse/${issue.key}`,
        fields: issue.fields,
        renderedFields: issue.renderedFields,
        transitions: issue.transitions,
        changelog: issue.changelog,
      };
    } catch (error) {
      this.logger.error(`Failed to fetch issue ${issueKey}`, error);
      
      if (error.response?.status === 404) {
        throw new NotFoundException(`Issue ${issueKey} not found`);
      }
      
      throw new BadRequestException(`Failed to fetch issue: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Update an existing issue
   */
  async updateIssue(userId: string, tenantId: string, issueKey: string, updateData: UpdateIssueDto) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    const payload: any = {
      fields: {},
    };

    // Build update payload
    if (updateData.summary) {
      payload.fields.summary = updateData.summary;
    }

    if (updateData.description) {
      payload.fields.description = {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: updateData.description,
              },
            ],
          },
        ],
      };
    }

    if (updateData.priority) {
      payload.fields.priority = { name: updateData.priority };
    }

    if (updateData.assigneeAccountId) {
      payload.fields.assignee = { accountId: updateData.assigneeAccountId };
    }

    if (updateData.labels) {
      payload.fields.labels = updateData.labels;
    }

    if (updateData.components) {
      payload.fields.components = updateData.components.map(name => ({ name }));
    }

    if (updateData.customFields) {
      Object.assign(payload.fields, updateData.customFields);
    }

    try {
      await axios.put(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'jira.issue.updated',
        resource: 'jira_issue',
        resourceId: issueKey,
        metadata: {
          integrationId: integration.id,
          updatedFields: Object.keys(payload.fields),
        },
      });

      this.logger.log(`Issue ${issueKey} updated successfully by user ${userId}`);

      return {
        success: true,
        message: `Issue ${issueKey} updated successfully`,
        url: `${integration.metadata.siteUrl}/browse/${issueKey}`,
      };
    } catch (error) {
      this.logger.error(`Failed to update issue ${issueKey}`, error);
      throw new BadRequestException(
        `Failed to update issue: ${error.response?.data?.errors ? JSON.stringify(error.response.data.errors) : error.response?.data?.errorMessages?.[0] || error.message}`
      );
    }
  }

  /**
   * Delete an issue
   */
  async deleteIssue(userId: string, tenantId: string, issueKey: string) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    try {
      await axios.delete(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'jira.issue.deleted',
        resource: 'jira_issue',
        resourceId: issueKey,
        metadata: {
          integrationId: integration.id,
        },
      });

      this.logger.log(`Issue ${issueKey} deleted successfully by user ${userId}`);

      return {
        success: true,
        message: `Issue ${issueKey} deleted successfully`,
      };
    } catch (error) {
      this.logger.error(`Failed to delete issue ${issueKey}`, error);
      
      if (error.response?.status === 404) {
        throw new NotFoundException(`Issue ${issueKey} not found`);
      }
      
      throw new BadRequestException(`Failed to delete issue: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Transition issue to a different status
   */
  async transitionIssue(userId: string, tenantId: string, issueKey: string, transitionData: TransitionIssueDto) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    const payload: any = {
      transition: {
        id: transitionData.transitionId,
      },
    };

    // Add comment if provided
    if (transitionData.comment) {
      payload.update = {
        comment: [
          {
            add: {
              body: {
                type: 'doc',
                version: 1,
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: transitionData.comment,
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      };
    }

    // Add resolution if provided
    if (transitionData.resolution) {
      payload.fields = {
        resolution: {
          name: transitionData.resolution,
        },
      };
    }

    try {
      await axios.post(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}/transitions`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'jira.issue.transitioned',
        resource: 'jira_issue',
        resourceId: issueKey,
        metadata: {
          integrationId: integration.id,
          transitionId: transitionData.transitionId,
        },
      });

      this.logger.log(`Issue ${issueKey} transitioned successfully by user ${userId}`);

      return {
        success: true,
        message: `Issue ${issueKey} transitioned successfully`,
        url: `${integration.metadata.siteUrl}/browse/${issueKey}`,
      };
    } catch (error) {
      this.logger.error(`Failed to transition issue ${issueKey}`, error);
      throw new BadRequestException(`Failed to transition issue: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Get available transitions for an issue
   */
  async getTransitions(userId: string, tenantId: string, issueKey: string) {
    const { accessToken, cloudId } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}/transitions`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      return response.data.transitions;
    } catch (error) {
      this.logger.error(`Failed to fetch transitions for issue ${issueKey}`, error);
      throw new BadRequestException(`Failed to fetch transitions: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Add a comment to an issue
   */
  async addComment(userId: string, tenantId: string, issueKey: string, commentData: AddCommentDto) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    const payload: any = {
      body: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: commentData.body,
              },
            ],
          },
        ],
      },
    };

    // Add visibility restrictions if provided
    if (commentData.visibility) {
      payload.visibility = commentData.visibility;
    }

    try {
      const response = await axios.post(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}/comment`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      const commentId = response.data.id;

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'jira.comment.added',
        resource: 'jira_comment',
        resourceId: commentId,
        metadata: {
          integrationId: integration.id,
          issueKey,
        },
      });

      this.logger.log(`Comment added to issue ${issueKey} by user ${userId}`);

      return {
        success: true,
        comment: response.data,
        url: `${integration.metadata.siteUrl}/browse/${issueKey}?focusedCommentId=${commentId}`,
      };
    } catch (error) {
      this.logger.error(`Failed to add comment to issue ${issueKey}`, error);
      throw new BadRequestException(`Failed to add comment: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Get comments for an issue
   */
  async getComments(userId: string, tenantId: string, issueKey: string) {
    const { accessToken, cloudId } = await this.getAuthContext(userId, tenantId);

    try {
      const response = await axios.get(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}/comment`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      return response.data.comments;
    } catch (error) {
      this.logger.error(`Failed to fetch comments for issue ${issueKey}`, error);
      throw new BadRequestException(`Failed to fetch comments: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Search issues using JQL
   */
  async searchIssues(userId: string, tenantId: string, searchParams: SearchIssuesDto) {
    const { accessToken, cloudId } = await this.getAuthContext(userId, tenantId);

    const payload: any = {
      jql: searchParams.jql,
      startAt: searchParams.startAt || 0,
      maxResults: searchParams.maxResults || 50,
    };

    if (searchParams.fields && searchParams.fields.length > 0) {
      payload.fields = searchParams.fields;
    }

    if (searchParams.expand && searchParams.expand.length > 0) {
      payload.expand = searchParams.expand;
    }

    try {
      const response = await axios.post(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/search`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      return {
        startAt: response.data.startAt,
        maxResults: response.data.maxResults,
        total: response.data.total,
        issues: response.data.issues,
      };
    } catch (error) {
      this.logger.error('Failed to search Jira issues', error);
      throw new BadRequestException(`Failed to search issues: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Assign issue to a user
   */
  async assignIssue(userId: string, tenantId: string, issueKey: string, assigneeAccountId: string) {
    const { accessToken, cloudId, integration } = await this.getAuthContext(userId, tenantId);

    try {
      await axios.put(
        `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${issueKey}/assignee`,
        {
          accountId: assigneeAccountId,
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      // Audit log
      await this.auditService.log({
        tenantId,
        userId,
        action: 'jira.issue.assigned',
        resource: 'jira_issue',
        resourceId: issueKey,
        metadata: {
          integrationId: integration.id,
          assigneeAccountId,
        },
      });

      this.logger.log(`Issue ${issueKey} assigned to ${assigneeAccountId} by user ${userId}`);

      return {
        success: true,
        message: `Issue ${issueKey} assigned successfully`,
        url: `${integration.metadata.siteUrl}/browse/${issueKey}`,
      };
    } catch (error) {
      this.logger.error(`Failed to assign issue ${issueKey}`, error);
      throw new BadRequestException(`Failed to assign issue: ${error.response?.data?.errorMessages?.[0] || error.message}`);
    }
  }

  /**
   * Get authentication context (access token, cloud ID, integration)
   */
  private async getAuthContext(userId: string, tenantId: string) {
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'jira',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Jira integration not found. Please connect your Jira account first.');
    }

    const accessToken = await this.jiraOAuthService.getUserAccessToken(userId, tenantId);
    const cloudId = integration.metadata.cloudId;

    return { accessToken, cloudId, integration };
  }
}
