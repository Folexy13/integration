import { Controller, Post, Get, Put, Delete, Body, Param, Query, Headers, BadRequestException, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiHeader, ApiBody, ApiParam, ApiQuery } from '@nestjs/swagger';
import { 
  JiraTicketService, 
  CreateIssueDto, 
  UpdateIssueDto, 
  TransitionIssueDto, 
  AddCommentDto,
  SearchIssuesDto 
} from './service';

@ApiTags('Jira Tickets')
@Controller('integrations/jira/tickets')
export class JiraTicketController {
  private readonly logger = new Logger(JiraTicketController.name);

  constructor(private readonly jiraTicketService: JiraTicketService) {}

  @Get('projects')
  @ApiOperation({ 
    summary: 'Get all Jira projects',
    description: 'Retrieve all projects accessible to the connected Jira account.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Projects retrieved successfully' })
  async getProjects(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.getProjects(userId, tenantId);
  }

  @Get('projects/:projectKey/issue-types')
  @ApiOperation({ 
    summary: 'Get issue types for a project',
    description: 'Retrieve available issue types (Task, Bug, Story, etc.) for a specific project.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'projectKey', description: 'Project key (e.g., PROJ)', example: 'PROJ' })
  @ApiResponse({ status: 200, description: 'Issue types retrieved successfully' })
  async getIssueTypes(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('projectKey') projectKey: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.getIssueTypes(userId, tenantId, projectKey);
  }

  @Get('priorities')
  @ApiOperation({ 
    summary: 'Get all priorities',
    description: 'Retrieve all available priorities (High, Medium, Low, etc.).'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiResponse({ status: 200, description: 'Priorities retrieved successfully' })
  async getPriorities(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.getPriorities(userId, tenantId);
  }

  @Post()
  @ApiOperation({ 
    summary: 'Create a new Jira issue',
    description: 'Create a new issue (ticket) in Jira with specified details.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['projectKey', 'summary', 'issueType'],
      properties: {
        projectKey: { type: 'string', example: 'PROJ', description: 'Project key' },
        summary: { type: 'string', example: 'Fix login bug', description: 'Issue summary/title' },
        description: { type: 'string', example: 'Users cannot login with email', description: 'Detailed description' },
        issueType: { type: 'string', example: 'Bug', description: 'Issue type (Task, Bug, Story, etc.)' },
        priority: { type: 'string', example: 'High', description: 'Priority level' },
        assigneeAccountId: { type: 'string', example: '557058:abc123', description: 'Jira account ID of assignee' },
        labels: { type: 'array', items: { type: 'string' }, example: ['backend', 'urgent'], description: 'Labels/tags' },
        components: { type: 'array', items: { type: 'string' }, example: ['Authentication'], description: 'Components' },
        parentKey: { type: 'string', example: 'PROJ-123', description: 'Parent issue key (for subtasks)' },
        customFields: { type: 'object', description: 'Custom field values' },
      },
    },
  })
  @ApiResponse({ 
    status: 201, 
    description: 'Issue created successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        issue: {
          type: 'object',
          properties: {
            id: { type: 'string', example: '10001' },
            key: { type: 'string', example: 'PROJ-123' },
            self: { type: 'string', example: 'https://api.atlassian.com/ex/jira/...' },
            url: { type: 'string', example: 'https://mysite.atlassian.net/browse/PROJ-123' },
          },
        },
      },
    },
  })
  async createIssue(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() issueData: CreateIssueDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.createIssue(userId, tenantId, issueData);
  }

  @Get(':issueKey')
  @ApiOperation({ 
    summary: 'Get issue details',
    description: 'Retrieve detailed information about a specific Jira issue.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiResponse({ status: 200, description: 'Issue details retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Issue not found' })
  async getIssue(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.getIssue(userId, tenantId, issueKey);
  }

  @Put(':issueKey')
  @ApiOperation({ 
    summary: 'Update an issue',
    description: 'Update fields of an existing Jira issue.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', example: 'Updated summary' },
        description: { type: 'string', example: 'Updated description' },
        priority: { type: 'string', example: 'High' },
        assigneeAccountId: { type: 'string', example: '557058:abc123' },
        statusId: { type: 'string', example: '3' },
        labels: { type: 'array', items: { type: 'string' }, example: ['backend'] },
        components: { type: 'array', items: { type: 'string' }, example: ['API'] },
        customFields: { type: 'object' },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Issue updated successfully' })
  async updateIssue(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
    @Body() updateData: UpdateIssueDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.updateIssue(userId, tenantId, issueKey, updateData);
  }

  @Delete(':issueKey')
  @ApiOperation({ 
    summary: 'Delete an issue',
    description: 'Permanently delete a Jira issue.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiResponse({ status: 200, description: 'Issue deleted successfully' })
  @ApiResponse({ status: 404, description: 'Issue not found' })
  async deleteIssue(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.deleteIssue(userId, tenantId, issueKey);
  }

  @Post(':issueKey/transitions')
  @ApiOperation({ 
    summary: 'Transition issue status',
    description: 'Move issue to a different status (e.g., To Do → In Progress → Done).'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['transitionId'],
      properties: {
        transitionId: { type: 'string', example: '31', description: 'Transition ID' },
        comment: { type: 'string', example: 'Moving to in progress', description: 'Optional comment' },
        resolution: { type: 'string', example: 'Done', description: 'Resolution name (for closing)' },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Issue transitioned successfully' })
  async transitionIssue(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
    @Body() transitionData: TransitionIssueDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.transitionIssue(userId, tenantId, issueKey, transitionData);
  }

  @Get(':issueKey/transitions')
  @ApiOperation({ 
    summary: 'Get available transitions',
    description: 'Get all available status transitions for an issue.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiResponse({ status: 200, description: 'Transitions retrieved successfully' })
  async getTransitions(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.getTransitions(userId, tenantId, issueKey);
  }

  @Post(':issueKey/comments')
  @ApiOperation({ 
    summary: 'Add a comment',
    description: 'Add a comment to a Jira issue.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['body'],
      properties: {
        body: { type: 'string', example: 'This is a comment', description: 'Comment text' },
        visibility: { 
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['role', 'group'], example: 'role' },
            value: { type: 'string', example: 'Administrators' },
          },
          description: 'Visibility restrictions',
        },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Comment added successfully' })
  async addComment(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
    @Body() commentData: AddCommentDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.addComment(userId, tenantId, issueKey, commentData);
  }

  @Get(':issueKey/comments')
  @ApiOperation({ 
    summary: 'Get issue comments',
    description: 'Retrieve all comments for a Jira issue.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiResponse({ status: 200, description: 'Comments retrieved successfully' })
  async getComments(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.getComments(userId, tenantId, issueKey);
  }

  @Post('search')
  @ApiOperation({ 
    summary: 'Search issues with JQL',
    description: 'Search for issues using Jira Query Language (JQL).'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['jql'],
      properties: {
        jql: { 
          type: 'string', 
          example: 'project = PROJ AND status = "In Progress"', 
          description: 'JQL query string' 
        },
        startAt: { type: 'number', example: 0, description: 'Starting index for pagination' },
        maxResults: { type: 'number', example: 50, description: 'Maximum results to return' },
        fields: { 
          type: 'array', 
          items: { type: 'string' }, 
          example: ['summary', 'status', 'assignee'],
          description: 'Fields to include in response' 
        },
        expand: { 
          type: 'array', 
          items: { type: 'string' }, 
          example: ['changelog', 'renderedFields'],
          description: 'Additional data to expand' 
        },
      },
    },
  })
  @ApiResponse({ 
    status: 200, 
    description: 'Search results returned',
    schema: {
      type: 'object',
      properties: {
        startAt: { type: 'number', example: 0 },
        maxResults: { type: 'number', example: 50 },
        total: { type: 'number', example: 150 },
        issues: { type: 'array', items: { type: 'object' } },
      },
    },
  })
  async searchIssues(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Body() searchParams: SearchIssuesDto,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.searchIssues(userId, tenantId, searchParams);
  }

  @Put(':issueKey/assignee')
  @ApiOperation({ 
    summary: 'Assign issue to user',
    description: 'Assign a Jira issue to a specific user.'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'issueKey', description: 'Issue key (e.g., PROJ-123)', example: 'PROJ-123' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['assigneeAccountId'],
      properties: {
        assigneeAccountId: { type: 'string', example: '557058:abc123', description: 'Jira account ID' },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Issue assigned successfully' })
  async assignIssue(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('issueKey') issueKey: string,
    @Body() body: { assigneeAccountId: string },
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('x-tenant-id and x-user-id headers are required');
    }

    return this.jiraTicketService.assignIssue(userId, tenantId, issueKey, body.assigneeAccountId);
  }
}
