import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuditLog, AuditLogDocument } from './schemas/audit-log.schema';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectModel(AuditLog.name) private auditLogModel: Model<AuditLogDocument>,
  ) {}

  async log(entry: Partial<AuditLog>): Promise<void> {
    try {
      const auditLog = new this.auditLogModel({
        ...entry,
        timestamp: new Date(),
        status: entry.error ? 'failure' : 'success',
      });

      await auditLog.save();
      
      this.logger.debug(`Audit log created: ${entry.action} for ${entry.tenantId}`);
    } catch (error) {
      this.logger.error('Failed to create audit log', error);
      // Don't throw - audit logging should not break the main flow
    }
  }

  async query(filters: {
    tenantId?: string;
    action?: string;
    userId?: string;
    startDate?: Date;
    endDate?: Date;
    limit?: number;
  }): Promise<AuditLog[]> {
    const query: any = {};

    if (filters.tenantId) query.tenantId = filters.tenantId;
    if (filters.action) query.action = filters.action;
    if (filters.userId) query.userId = filters.userId;

    if (filters.startDate || filters.endDate) {
      query.timestamp = {};
      if (filters.startDate) query.timestamp.$gte = filters.startDate;
      if (filters.endDate) query.timestamp.$lte = filters.endDate;
    }

    return this.auditLogModel
      .find(query)
      .sort({ timestamp: -1 })
      .limit(filters.limit || 100)
      .exec();
  }

  async getByCorrelationId(correlationId: string): Promise<AuditLog[]> {
    return this.auditLogModel
      .find({ correlationId })
      .sort({ timestamp: 1 })
      .exec();
  }

  async deleteOldLogs(daysToKeep: number = 90): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

    const result = await this.auditLogModel.deleteMany({
      timestamp: { $lt: cutoffDate },
    });

    this.logger.log(`Deleted ${result.deletedCount} old audit logs`);
    return result.deletedCount;
  }
}