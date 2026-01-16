import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import axios from 'axios';
import { Integration, IntegrationDocument } from '@/modules/integration/schemas/integration.schema';
import { SecurityService } from '@/modules/security/security.service';
import { AuditService } from '@/modules/audit/audit.service';

export interface PipelineStatus {
  uuid: string;
  buildNumber: number;
  state: {
    name: 'PENDING' | 'IN_PROGRESS' | 'SUCCESSFUL' | 'FAILED' | 'STOPPED' | 'ERROR';
    type: 'pipeline_state';
    result?: {
      name: 'SUCCESSFUL' | 'FAILED' | 'ERROR' | 'STOPPED';
      type: 'pipeline_result';
    };
  };
  createdOn: string;
  completedOn?: string;
  durationInSeconds?: number;
  buildSecondsUsed?: number;
  trigger: {
    name: string;
    type: 'push' | 'manual' | 'schedule' | 'pullrequest';
  };
  target: {
    type: 'pipeline_ref_target';
    refType: 'branch' | 'tag';
    refName: string;
    commit: {
      hash: string;
      type: 'commit';
    };
    selector: {
      type: 'default' | 'custom' | 'branches' | 'tags';
      pattern?: string;
    };
  };
  creator: {
    displayName: string;
    uuid: string;
    username: string;
  };
  repository: {
    name: string;
    fullName: string;
    uuid: string;
  };
}

export interface PipelineStep {
  uuid: string;
  name: string;
  state: {
    name: 'PENDING' | 'IN_PROGRESS' | 'SUCCESSFUL' | 'FAILED';
    type: 'pipeline_step_state';
    result?: {
      name: 'SUCCESSFUL' | 'FAILED' | 'ERROR';
      type: 'pipeline_step_result';
    };
  };
  startedOn?: string;
  completedOn?: string;
  durationInSeconds?: number;
  scriptCommands?: Array<{
    command: string;
    name: string;
  }>;
}

@Injectable()
export class BitbucketPipelineService {
  private readonly logger = new Logger(BitbucketPipelineService.name);

  constructor(
    @InjectModel(Integration.name)
    private readonly integrationModel: Model<IntegrationDocument>,
    private readonly securityService: SecurityService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Get list of pipelines for a repository
   */
  async getRepositoryPipelines(
    tenantId: string,
    userId: string,
    workspace: string,
    repoSlug: string,
    options?: {
      page?: number;
      pagelen?: number;
      status?: 'SUCCESSFUL' | 'FAILED' | 'IN_PROGRESS' | 'PENDING';
      sort?: '-created_on' | 'created_on';
    },
  ): Promise<{
    values: PipelineStatus[];
    page: number;
    pagelen: number;
    size: number;
    next?: string;
  }> {
    this.logger.log(
      `Fetching pipelines for ${workspace}/${repoSlug} (tenant: ${tenantId})`,
    );

    // Get integration
    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    // Get access token
    const accessToken = await this.getValidAccessToken(integration, tenantId);

    // Build query parameters
    const params = new URLSearchParams({
      page: (options?.page || 1).toString(),
      pagelen: (options?.pagelen || 30).toString(),
    });

    if (options?.status) {
      params.append('target.state', options.status);
    }

    if (options?.sort) {
      params.append('sort', options.sort);
    }

    try {
      // Fetch pipelines
      const response = await axios.get(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/pipelines?${params}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      await this.auditService.log({
        tenantId,
        action: 'bitbucket.pipelines.list',
        resource: 'bitbucket_repository',
        resourceId: `${workspace}/${repoSlug}`,
        metadata: {
          userId,
          count: response.data.values?.length || 0,
          page: options?.page,
          status: options?.status,
        },
      });

      return response.data;
    } catch (error) {
      this.logger.error(`Failed to fetch pipelines for ${workspace}/${repoSlug}`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get specific pipeline details
   */
  async getPipeline(
    tenantId: string,
    userId: string,
    workspace: string,
    repoSlug: string,
    pipelineUuid: string,
  ): Promise<PipelineStatus> {
    this.logger.log(
      `Fetching pipeline ${pipelineUuid} for ${workspace}/${repoSlug}`,
    );

    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    const accessToken = await this.getValidAccessToken(integration, tenantId);

    try {
      const response = await axios.get(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/pipelines/${pipelineUuid}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      await this.auditService.log({
        tenantId,
        action: 'bitbucket.pipeline.get',
        resource: 'bitbucket_pipeline',
        resourceId: pipelineUuid,
        metadata: {
          userId,
          repository: `${workspace}/${repoSlug}`,
          status: response.data.state?.name,
        },
      });

      return response.data;
    } catch (error) {
      this.logger.error(`Failed to fetch pipeline ${pipelineUuid}`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get pipeline steps
   */
  async getPipelineSteps(
    tenantId: string,
    userId: string,
    workspace: string,
    repoSlug: string,
    pipelineUuid: string,
  ): Promise<{ values: PipelineStep[] }> {
    this.logger.log(
      `Fetching steps for pipeline ${pipelineUuid}`,
    );

    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    const accessToken = await this.getValidAccessToken(integration, tenantId);

    try {
      const response = await axios.get(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/pipelines/${pipelineUuid}/steps/`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      return response.data;
    } catch (error) {
      this.logger.error(`Failed to fetch pipeline steps`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get logs for a specific pipeline step
   */
  async getStepLogs(
    tenantId: string,
    userId: string,
    workspace: string,
    repoSlug: string,
    pipelineUuid: string,
    stepUuid: string,
  ): Promise<string> {
    this.logger.log(
      `Fetching logs for step ${stepUuid} in pipeline ${pipelineUuid}`,
    );

    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    const accessToken = await this.getValidAccessToken(integration, tenantId);

    try {
      const response = await axios.get(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/pipelines/${pipelineUuid}/steps/${stepUuid}/log`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'text/plain',
          },
          responseType: 'text',
        },
      );

      return response.data;
    } catch (error) {
      this.logger.error(`Failed to fetch step logs`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Stop a running pipeline
   */
  async stopPipeline(
    tenantId: string,
    userId: string,
    workspace: string,
    repoSlug: string,
    pipelineUuid: string,
  ): Promise<void> {
    this.logger.log(
      `Stopping pipeline ${pipelineUuid} for ${workspace}/${repoSlug}`,
    );

    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    const accessToken = await this.getValidAccessToken(integration, tenantId);

    try {
      await axios.post(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/pipelines/${pipelineUuid}/stopPipeline`,
        {},
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      await this.auditService.log({
        tenantId,
        action: 'bitbucket.pipeline.stop',
        resource: 'bitbucket_pipeline',
        resourceId: pipelineUuid,
        metadata: {
          userId,
          repository: `${workspace}/${repoSlug}`,
        },
      });
    } catch (error) {
      this.logger.error(`Failed to stop pipeline ${pipelineUuid}`, error);
      
      if (axios.isAxiosError(error)) {
        throw new BadRequestException(
          `Bitbucket API error: ${error.response?.data?.error?.message || error.message}`
        );
      }
      
      throw error;
    }
  }

  /**
   * Get pipeline configuration (bitbucket-pipelines.yml)
   */
  async getPipelineConfig(
    tenantId: string,
    userId: string,
    workspace: string,
    repoSlug: string,
  ): Promise<any> {
    this.logger.log(
      `Fetching pipeline config for ${workspace}/${repoSlug}`,
    );

    const integration = await this.integrationModel.findOne({
      tenantId,
      type: 'bitbucket',
      'metadata.userId': userId,
      active: true,
    });

    if (!integration) {
      throw new BadRequestException('Bitbucket integration not found');
    }

    const accessToken = await this.getValidAccessToken(integration, tenantId);

    try {
      const response = await axios.get(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repoSlug}/pipelines_config`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
      );

      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return { enabled: false, hasConfiguration: false };
      }
      
      this.logger.error(`Failed to fetch pipeline config`, error);
      throw error;
    }
  }

  /**
   * Get valid access token (with refresh if needed)
   */
  private async getValidAccessToken(integration: IntegrationDocument, tenantId: string): Promise<string> {
    const encryptedToken = integration.config.credentials as string;
    const decryptedData = await this.securityService.decryptForTenant(encryptedToken);
    const accessToken = decryptedData.data;

    // Check if token is expired
    const tokenExpiresAt = integration.config.options?.tokenExpiresAt;
    if (tokenExpiresAt && new Date(tokenExpiresAt) <= new Date()) {
      this.logger.warn('Access token expired. Please reconnect Bitbucket integration.');
      throw new BadRequestException('Access token expired. Please reconnect Bitbucket integration.');
    }

    return accessToken;
  }
}
