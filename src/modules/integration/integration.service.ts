import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Integration, IntegrationDocument } from './schemas/integration.schema';
import { SecurityService } from '../security/security.service';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class IntegrationService {
  private readonly logger = new Logger(IntegrationService.name);

  constructor(
    @InjectModel(Integration.name) private readonly integrationModel: Model<IntegrationDocument>,
    private readonly securityService: SecurityService,
  ) {}

  async create(tenantId: string, data: Partial<Integration>): Promise<Integration> {
    try {
      // Encrypt sensitive credentials
      if (data.config?.credentials) {
        const encrypted = await this.securityService.encryptForTenant(
          JSON.stringify(data.config.credentials),
          tenantId,
        );
        data.config.credentials = encrypted as any;
      }

      const integration = new this.integrationModel({
        ...data,
        id: uuidv4(),
        tenantId,
      });

      await integration.save();
      this.logger.log(`Created integration: ${integration.name} for tenant ${tenantId}`);
      return integration;
    } catch (error) {
      this.logger.error('Failed to create integration', error);
      throw error;
    }
  }

  async findByTenant(tenantId: string): Promise<Integration[]> {
    return this.integrationModel.find({ tenantId, active: true }).exec();
  }

  async findById(id: string, tenantId: string): Promise<Integration> {
    const integration = await this.integrationModel.findOne({ id, tenantId }).exec();
    if (!integration) {
      throw new NotFoundException(`Integration ${id} not found`);
    }
    return integration;
  }

  async findByType(tenantId: string, type: string): Promise<Integration[]> {
    return this.integrationModel.find({ tenantId, type, active: true }).exec();
  }

  async update(id: string, tenantId: string, updates: Partial<Integration>): Promise<Integration> {
    // Encrypt credentials if being updated
    if (updates.config?.credentials) {
      const encrypted = await this.securityService.encryptForTenant(
        JSON.stringify(updates.config.credentials),
        tenantId,
      );
      updates.config.credentials = encrypted as any;
    }

    const integration = await this.integrationModel
      .findOneAndUpdate({ id, tenantId }, updates, { new: true })
      .exec();

    if (!integration) {
      throw new NotFoundException(`Integration ${id} not found`);
    }

    return integration;
  }

  async delete(id: string, tenantId: string): Promise<void> {
    const result = await this.integrationModel.deleteOne({ id, tenantId }).exec();
    if (result.deletedCount === 0) {
      throw new NotFoundException(`Integration ${id} not found`);
    }
    this.logger.log(`Deleted integration: ${id} for tenant ${tenantId}`);
  }

  async getDecryptedCredentials(integration: Integration): Promise<any> {
    if (!integration.config?.credentials) {
      return null;
    }

    try {
      const decrypted = await this.securityService.decryptForTenant(
        integration.config.credentials as any,
      );
      return JSON.parse(decrypted.data);
    } catch (error) {
      this.logger.error('Failed to decrypt credentials', error);
      return null;
    }
  }

  async updateLastSync(id: string, tenantId: string): Promise<void> {
    await this.integrationModel.updateOne(
      { id, tenantId },
      { lastSyncAt: new Date() },
    ).exec();
  }

  async updateLastError(id: string, tenantId: string, error: string): Promise<void> {
    await this.integrationModel.updateOne(
      { id, tenantId },
      { 
        lastErrorAt: new Date(),
        lastError: error,
      },
    ).exec();
  }

  async testConnection(id: string, tenantId: string): Promise<{ success: boolean; message: string }> {
    const integration = await this.findById(id, tenantId);
    
    // This would be expanded to actually test the connection
    // For now, just return a mock response
    return {
      success: true,
      message: `Connection test for ${integration.type} integration "${integration.name}" would be performed here`,
    };
  }
}