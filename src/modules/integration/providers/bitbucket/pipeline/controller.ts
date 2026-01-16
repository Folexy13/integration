import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Headers,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiHeader } from '@nestjs/swagger';
import { BitbucketPipelineService } from './service';

@ApiTags('Bitbucket Pipelines')
@Controller('integrations/bitbucket/pipelines')
export class BitbucketPipelineController {
  constructor(
    private readonly pipelineService: BitbucketPipelineService,
  ) {}

  /**
   * GET /integrations/bitbucket/pipelines/:workspace/:repoSlug
   * List all pipelines for a repository
   */
  @Get(':workspace/:repoSlug')
  @ApiOperation({ 
    summary: 'List pipelines for a repository',
    description: 'Fetches all pipeline runs for a Bitbucket repository with optional filtering'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true, description: 'Tenant identifier' })
  @ApiHeader({ name: 'x-user-id', required: true, description: 'User identifier' })
  @ApiParam({ name: 'workspace', description: 'Workspace slug', example: 'my-workspace' })
  @ApiParam({ name: 'repoSlug', description: 'Repository slug', example: 'my-repo' })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1, description: 'Page number' })
  @ApiQuery({ name: 'pagelen', required: false, type: Number, example: 30, description: 'Results per page (max 100)' })
  @ApiQuery({ name: 'status', required: false, enum: ['SUCCESSFUL', 'FAILED', 'IN_PROGRESS', 'PENDING'], description: 'Filter by pipeline status' })
  @ApiQuery({ name: 'sort', required: false, enum: ['-created_on', 'created_on'], description: 'Sort order' })
  @ApiResponse({ 
    status: 200,
    description: 'List of pipelines with pagination',
    schema: {
      type: 'object',
      properties: {
        values: { type: 'array', items: { type: 'object' } },
        page: { type: 'number' },
        pagelen: { type: 'number' },
        size: { type: 'number' },
        next: { type: 'string' }
      }
    }
  })
  async getRepositoryPipelines(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('workspace') workspace: string,
    @Param('repoSlug') repoSlug: string,
    @Query('page') page?: string,
    @Query('pagelen') pagelen?: string,
    @Query('status') status?: 'SUCCESSFUL' | 'FAILED' | 'IN_PROGRESS' | 'PENDING',
    @Query('sort') sort?: '-created_on' | 'created_on',
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug) {
      throw new BadRequestException('Missing workspace or repository slug');
    }

    return this.pipelineService.getRepositoryPipelines(
      tenantId,
      userId,
      workspace,
      repoSlug,
      {
        page: page ? parseInt(page) : undefined,
        pagelen: pagelen ? parseInt(pagelen) : undefined,
        status,
        sort,
      },
    );
  }

  /**
   * GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid
   * Get specific pipeline details
   */
  @Get(':workspace/:repoSlug/:pipelineUuid')
  @ApiOperation({ 
    summary: 'Get pipeline details',
    description: 'Fetches detailed information about a specific pipeline run'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'workspace', description: 'Workspace slug' })
  @ApiParam({ name: 'repoSlug', description: 'Repository slug' })
  @ApiParam({ name: 'pipelineUuid', description: 'Pipeline UUID', example: '{pipeline-uuid}' })
  @ApiResponse({ status: 200, description: 'Pipeline details' })
  async getPipeline(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('workspace') workspace: string,
    @Param('repoSlug') repoSlug: string,
    @Param('pipelineUuid') pipelineUuid: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug || !pipelineUuid) {
      throw new BadRequestException('Missing required parameters');
    }

    return this.pipelineService.getPipeline(
      tenantId,
      userId,
      workspace,
      repoSlug,
      pipelineUuid,
    );
  }

  /**
   * GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid/steps
   * Get pipeline steps
   */
  @Get(':workspace/:repoSlug/:pipelineUuid/steps')
  @ApiOperation({ 
    summary: 'Get pipeline steps',
    description: 'Fetches all steps (build, test, deploy, etc.) for a pipeline'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'workspace', description: 'Workspace slug' })
  @ApiParam({ name: 'repoSlug', description: 'Repository slug' })
  @ApiParam({ name: 'pipelineUuid', description: 'Pipeline UUID' })
  @ApiResponse({ 
    status: 200,
    description: 'List of pipeline steps',
    schema: {
      type: 'object',
      properties: {
        values: { type: 'array', items: { type: 'object' } }
      }
    }
  })
  async getPipelineSteps(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('workspace') workspace: string,
    @Param('repoSlug') repoSlug: string,
    @Param('pipelineUuid') pipelineUuid: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug || !pipelineUuid) {
      throw new BadRequestException('Missing required parameters');
    }

    return this.pipelineService.getPipelineSteps(
      tenantId,
      userId,
      workspace,
      repoSlug,
      pipelineUuid,
    );
  }

  /**
   * GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid/steps/:stepUuid/logs
   * Get logs for a specific step
   */
  @Get(':workspace/:repoSlug/:pipelineUuid/steps/:stepUuid/logs')
  @ApiOperation({ 
    summary: 'Get step logs',
    description: 'Retrieves the console logs for a specific pipeline step'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'workspace', description: 'Workspace slug' })
  @ApiParam({ name: 'repoSlug', description: 'Repository slug' })
  @ApiParam({ name: 'pipelineUuid', description: 'Pipeline UUID' })
  @ApiParam({ name: 'stepUuid', description: 'Step UUID' })
  @ApiResponse({ 
    status: 200,
    description: 'Step logs as plain text',
    type: String
  })
  async getStepLogs(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('workspace') workspace: string,
    @Param('repoSlug') repoSlug: string,
    @Param('pipelineUuid') pipelineUuid: string,
    @Param('stepUuid') stepUuid: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug || !pipelineUuid || !stepUuid) {
      throw new BadRequestException('Missing required parameters');
    }

    return this.pipelineService.getStepLogs(
      tenantId,
      userId,
      workspace,
      repoSlug,
      pipelineUuid,
      stepUuid,
    );
  }

  /**
   * POST /integrations/bitbucket/pipelines/:workspace/:repoSlug/:pipelineUuid/stop
   * Stop a running pipeline
   */
  @Post(':workspace/:repoSlug/:pipelineUuid/stop')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ 
    summary: 'Stop a running pipeline',
    description: 'Stops a pipeline that is currently in progress'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'workspace', description: 'Workspace slug' })
  @ApiParam({ name: 'repoSlug', description: 'Repository slug' })
  @ApiParam({ name: 'pipelineUuid', description: 'Pipeline UUID' })
  @ApiResponse({ 
    status: 200,
    description: 'Pipeline stopped successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' }
      }
    }
  })
  async stopPipeline(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('workspace') workspace: string,
    @Param('repoSlug') repoSlug: string,
    @Param('pipelineUuid') pipelineUuid: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug || !pipelineUuid) {
      throw new BadRequestException('Missing required parameters');
    }

    await this.pipelineService.stopPipeline(
      tenantId,
      userId,
      workspace,
      repoSlug,
      pipelineUuid,
    );
    
    return { success: true, message: 'Pipeline stopped successfully' };
  }

  /**
   * GET /integrations/bitbucket/pipelines/:workspace/:repoSlug/config
   * Get pipeline configuration
   */
  @Get(':workspace/:repoSlug/config')
  @ApiOperation({ 
    summary: 'Get pipeline configuration',
    description: 'Checks if Bitbucket Pipelines is enabled and retrieves configuration'
  })
  @ApiHeader({ name: 'x-tenant-id', required: true })
  @ApiHeader({ name: 'x-user-id', required: true })
  @ApiParam({ name: 'workspace', description: 'Workspace slug' })
  @ApiParam({ name: 'repoSlug', description: 'Repository slug' })
  @ApiResponse({ 
    status: 200,
    description: 'Pipeline configuration',
    schema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        hasConfiguration: { type: 'boolean' }
      }
    }
  })
  async getPipelineConfig(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-id') userId: string,
    @Param('workspace') workspace: string,
    @Param('repoSlug') repoSlug: string,
  ) {
    if (!tenantId || !userId) {
      throw new BadRequestException('Missing tenant ID or user ID');
    }

    if (!workspace || !repoSlug) {
      throw new BadRequestException('Missing workspace or repository slug');
    }

    return this.pipelineService.getPipelineConfig(
      tenantId,
      userId,
      workspace,
      repoSlug,
    );
  }
}
