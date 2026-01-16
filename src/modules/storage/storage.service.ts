import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as crypto from 'crypto';
import { Readable } from 'stream';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3Client: S3Client;
  private readonly bucket: string;

  constructor(private readonly configService: ConfigService) {
    const region = this.configService.get<string>('aws.s3.region', 'us-east-1');
    const endpoint = this.configService.get<string>('aws.s3.endpoint');
    
    this.s3Client = new S3Client({
      region,
      endpoint,
      forcePathStyle: true, // Required for MinIO
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'minioadmin',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'minioadmin123',
      },
    });
    
    this.bucket = this.configService.get<string>('aws.s3.bucket', 'hayrok-integration-payloads');
  }

  async uploadPayload(key: string, payload: any): Promise<string> {
    try {
      const content = JSON.stringify(payload);
      const contentHash = crypto.createHash('sha256').update(content).digest('hex');
      
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: content,
        ContentType: 'application/json',
        Metadata: {
          'content-hash': contentHash,
          'uploaded-at': new Date().toISOString(),
        },
        ServerSideEncryption: 'AES256',
      });

      await this.s3Client.send(command);
      
      this.logger.debug(`Uploaded payload to S3: ${key}`);
      return key;
    } catch (error) {
      this.logger.error(`Failed to upload payload: ${error.message}`, error.stack);
      throw error;
    }
  }

  async getPayload(key: string): Promise<any> {
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });

      const response = await this.s3Client.send(command);
      const stream = response.Body as Readable;
      
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      
      const content = Buffer.concat(chunks).toString('utf-8');
      return JSON.parse(content);
    } catch (error) {
      this.logger.error(`Failed to get payload: ${error.message}`, error.stack);
      throw error;
    }
  }

  async deletePayload(key: string): Promise<void> {
    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });

      await this.s3Client.send(command);
      this.logger.debug(`Deleted payload from S3: ${key}`);
    } catch (error) {
      this.logger.error(`Failed to delete payload: ${error.message}`, error.stack);
      throw error;
    }
  }

  async getSignedUrl(key: string, expiresIn = 3600): Promise<string> {
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });

      const url = await getSignedUrl(this.s3Client, command, { expiresIn });
      return url;
    } catch (error) {
      this.logger.error(`Failed to generate signed URL: ${error.message}`, error.stack);
      throw error;
    }
  }

  async checkPayloadExists(key: string): Promise<boolean> {
    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });

      await this.s3Client.send(command);
      return true;
    } catch (error) {
      if (error.name === 'NotFound') {
        return false;
      }
      throw error;
    }
  }

  async uploadLargePayload(key: string, stream: Readable): Promise<string> {
    try {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: stream,
        ContentType: 'application/octet-stream',
        ServerSideEncryption: 'AES256',
      });

      await this.s3Client.send(command);
      
      this.logger.debug(`Uploaded large payload to S3: ${key}`);
      return key;
    } catch (error) {
      this.logger.error(`Failed to upload large payload: ${error.message}`, error.stack);
      throw error;
    }
  }

  /**
   * Store webhook payload for audit/debugging
   */
  async storeWebhookPayload(
    tenantId: string,
    integrationId: string,
    webhookId: string,
    payload: any,
  ): Promise<string> {
    const key = `webhooks/${tenantId}/${integrationId}/${webhookId}.json`;
    await this.uploadPayload(key, payload);
    return key;
  }
}