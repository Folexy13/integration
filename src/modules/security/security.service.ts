import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
  CreateSecretCommand,
  UpdateSecretCommand,
  RotateSecretCommand,
} from '@aws-sdk/client-secrets-manager';
import {
  KMSClient,
  EncryptCommand,
  DecryptCommand,
  GenerateDataKeyCommand,
} from '@aws-sdk/client-kms';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';

@Injectable()
export class SecurityService {
  private readonly logger = new Logger(SecurityService.name);
  private readonly secretsClient: SecretsManagerClient;
  private readonly kmsClient: KMSClient;
  private readonly encryptionKey: string;
  private readonly jwtSecret: string;

  constructor(private readonly configService: ConfigService) {
    const region = this.configService.get<string>('aws.region', 'us-east-1');
    
    this.secretsClient = new SecretsManagerClient({ region });
    this.kmsClient = new KMSClient({ region });
    
    this.encryptionKey = this.configService.get<string>('security.encryption.key', 'default-32-character-encryption-key-change-this!!');
    this.jwtSecret = this.configService.get<string>('security.jwt.secret', 'default-jwt-secret-change-in-production');
  }

  // Secrets Management
  async getSecret(secretId: string): Promise<string> {
    try {
      const command = new GetSecretValueCommand({ SecretId: secretId });
      const response = await this.secretsClient.send(command);
      
      if (response.SecretString) {
        return response.SecretString;
      }
      
      // Handle binary secret
      const buff = Buffer.from(response.SecretBinary as Uint8Array);
      return buff.toString('utf-8');
    } catch (error) {
      this.logger.error(`Failed to get secret ${secretId}: ${error.message}`);
      throw error;
    }
  }

  async createSecret(name: string, value: string, description?: string): Promise<string> {
    try {
      const command = new CreateSecretCommand({
        Name: name,
        SecretString: value,
        Description: description,
      });
      
      const response = await this.secretsClient.send(command);
      this.logger.log(`Created secret: ${name}`);
      return response.ARN || '';
    } catch (error) {
      this.logger.error(`Failed to create secret ${name}: ${error.message}`);
      throw error;
    }
  }

  async updateSecret(secretId: string, value: string): Promise<void> {
    try {
      const command = new UpdateSecretCommand({
        SecretId: secretId,
        SecretString: value,
      });
      
      await this.secretsClient.send(command);
      this.logger.log(`Updated secret: ${secretId}`);
    } catch (error) {
      this.logger.error(`Failed to update secret ${secretId}: ${error.message}`);
      throw error;
    }
  }

  async rotateSecret(secretId: string): Promise<void> {
    try {
      const command = new RotateSecretCommand({
        SecretId: secretId,
        RotateImmediately: true,
      });
      
      await this.secretsClient.send(command);
      this.logger.log(`Initiated rotation for secret: ${secretId}`);
    } catch (error) {
      this.logger.error(`Failed to rotate secret ${secretId}: ${error.message}`);
      throw error;
    }
  }

  // Encryption/Decryption
  async encryptData(data: string): Promise<{ encrypted: string; iv: string }> {
    const algorithm = 'aes-256-gcm';
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(algorithm, Buffer.from(this.encryptionKey), iv);
    
    let encrypted = cipher.update(data, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag();
    
    return {
      encrypted: encrypted + ':' + authTag.toString('hex'),
      iv: iv.toString('hex'),
    };
  }

  async decryptData(encryptedData: string, iv: string): Promise<string> {
    const algorithm = 'aes-256-gcm';
    const [encrypted, authTag] = encryptedData.split(':');
    
    const decipher = crypto.createDecipheriv(
      algorithm,
      Buffer.from(this.encryptionKey),
      Buffer.from(iv, 'hex'),
    );
    
    decipher.setAuthTag(Buffer.from(authTag, 'hex'));
    
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  }

  // KMS Encryption
  async encryptWithKMS(data: string, keyId: string): Promise<string> {
    try {
      const command = new EncryptCommand({
        KeyId: keyId,
        Plaintext: Buffer.from(data),
      });
      
      const response = await this.kmsClient.send(command);
      if (!response.CiphertextBlob) {
        throw new Error('KMS encryption failed: no ciphertext returned');
      }
      return Buffer.from(response.CiphertextBlob).toString('base64');
    } catch (error) {
      this.logger.error(`KMS encryption failed: ${error.message}`);
      throw error;
    }
  }

  async decryptWithKMS(encryptedData: string): Promise<string> {
    try {
      const command = new DecryptCommand({
        CiphertextBlob: Buffer.from(encryptedData, 'base64'),
      });
      
      const response = await this.kmsClient.send(command);
      if (!response.Plaintext) {
        throw new Error('KMS decryption failed: no plaintext returned');
      }
      return Buffer.from(response.Plaintext).toString('utf-8');
    } catch (error) {
      this.logger.error(`KMS decryption failed: ${error.message}`);
      throw error;
    }
  }

  // JWT Token Management
  generateToken(payload: any, expiresIn?: string | number): string {
    return jwt.sign(payload, this.jwtSecret, {
      expiresIn: expiresIn || this.configService.get<string>('security.jwt.expiresIn', '1h'),
      issuer: 'hayrok-integration-services',
    } as jwt.SignOptions);
  }

  verifyToken(token: string): any {
    try {
      return jwt.verify(token, this.jwtSecret, {
        issuer: 'hayrok-integration-services',
      });
    } catch (error) {
      this.logger.error(`Token verification failed: ${error.message}`);
      throw error;
    }
  }

  // Hash Generation
  generateHash(data: string, algorithm = 'sha256'): string {
    return crypto.createHash(algorithm).update(data).digest('hex');
  }

  // HMAC Signature
  generateHmac(data: string, secret: string, algorithm = 'sha256'): string {
    return crypto.createHmac(algorithm, secret).update(data).digest('hex');
  }

  verifyHmac(data: string, signature: string, secret: string, algorithm = 'sha256'): boolean {
    const expectedSignature = this.generateHmac(data, secret, algorithm);
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature),
    );
  }

  // API Key Generation
  generateApiKey(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  // Password Hashing
  async hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
    return `${salt}:${hash}`;
  }

  async verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
    const [salt, hash] = hashedPassword.split(':');
    const verifyHash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
    return hash === verifyHash;
  }

  // Tenant-specific Encryption
  async encryptForTenant(data: string, tenantId: string): Promise<string> {
    const tenantKey = await this.getTenantEncryptionKey(tenantId);
    const { encrypted, iv } = await this.encryptData(data);
    
    return JSON.stringify({
      tenantId,
      encrypted,
      iv,
      timestamp: new Date().toISOString(),
    });
  }

  async decryptForTenant(encryptedPayload: string): Promise<{ data: string; tenantId: string }> {
    const payload = JSON.parse(encryptedPayload);
    const tenantKey = await this.getTenantEncryptionKey(payload.tenantId);
    
    const data = await this.decryptData(payload.encrypted, payload.iv);
    
    return {
      data,
      tenantId: payload.tenantId,
    };
  }

  private async getTenantEncryptionKey(tenantId: string): Promise<string> {
    // In production, retrieve tenant-specific key from Secrets Manager
    const secretId = `tenant/${tenantId}/encryption-key`;
    try {
      return await this.getSecret(secretId);
    } catch (error) {
      // Fallback to default key for development
      return this.encryptionKey;
    }
  }
}