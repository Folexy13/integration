import * as Joi from 'joi';

export const validateConfig = (config: Record<string, any>) => {
  const schema = Joi.object({
    PORT: Joi.number().default(3000),
    NODE_ENV: Joi.string()
      .valid('development', 'production', 'test', 'staging')
      .default('development'),
    
    // MongoDB
    MONGODB_URI: Joi.string().uri().required(),
    
    // Redis
    REDIS_HOST: Joi.string().default('localhost'),
    REDIS_PORT: Joi.number().default(6379),
    REDIS_PASSWORD: Joi.string().optional(),
    REDIS_DB: Joi.number().default(0),
    
    // Kafka
    KAFKA_CLIENT_ID: Joi.string().default('hayrok-integration-services'),
    KAFKA_BROKERS: Joi.string().default('localhost:9092'),
    KAFKA_GROUP_ID: Joi.string().default('integration-services-group'),
    KAFKA_SSL: Joi.boolean().default(false),
    KAFKA_SASL_USERNAME: Joi.string().optional(),
    KAFKA_SASL_PASSWORD: Joi.string().when('KAFKA_SASL_USERNAME', {
      is: Joi.exist(),
      then: Joi.required(),
    }),
    
    // AWS
    AWS_REGION: Joi.string().default('us-east-1'),
    S3_BUCKET: Joi.string().default('hayrok-integration-payloads'),
    S3_REGION: Joi.string().optional(),
    SECRETS_MANAGER_REGION: Joi.string().optional(),
    KMS_KEY_ID: Joi.string().optional(),
    KMS_REGION: Joi.string().optional(),
    
    // OpenSearch
    OPENSEARCH_NODE: Joi.string().uri().default('http://localhost:9200'),
    OPENSEARCH_USERNAME: Joi.string().default('admin'),
    OPENSEARCH_PASSWORD: Joi.string().default('admin'),
    
    // Security
    JWT_SECRET: Joi.string().min(32).required(),
    JWT_EXPIRES_IN: Joi.string().default('1h'),
    ENCRYPTION_KEY: Joi.string().length(32).required(),
    
    // Webhook Secrets
    WEBHOOK_SECRET_SNYK: Joi.string().optional(),
    WEBHOOK_SECRET_GITHUB: Joi.string().optional(),
    WEBHOOK_SECRET_GITLAB: Joi.string().optional(),
    WEBHOOK_SECRET_JIRA: Joi.string().optional(),
    WEBHOOK_SECRET_SLACK: Joi.string().optional(),
    
    // Rate Limiting
    RATE_LIMIT_TTL: Joi.number().default(60),
    RATE_LIMIT_MAX: Joi.number().default(100),
    
    // Connectors
    JIRA_BASE_URL: Joi.string().uri().optional(),
    JIRA_EMAIL: Joi.string().email().optional(),
    JIRA_API_TOKEN: Joi.string().optional(),
    
    SLACK_BOT_TOKEN: Joi.string().optional(),
    SLACK_SIGNING_SECRET: Joi.string().optional(),
    
    GITHUB_TOKEN: Joi.string().optional(),
    GITHUB_WEBHOOK_SECRET: Joi.string().optional(),
    
    GITLAB_TOKEN: Joi.string().optional(),
    GITLAB_WEBHOOK_SECRET: Joi.string().optional(),
    
    SERVICENOW_INSTANCE: Joi.string().optional(),
    SERVICENOW_USERNAME: Joi.string().optional(),
    SERVICENOW_PASSWORD: Joi.string().optional(),
    
    // Email
    SMTP_HOST: Joi.string().default('localhost'),
    SMTP_PORT: Joi.number().default(587),
    SMTP_SECURE: Joi.boolean().default(false),
    SMTP_USER: Joi.string().optional(),
    SMTP_PASS: Joi.string().optional(),
    EMAIL_FROM: Joi.string().email().default('noreply@hayrok.com'),
    
    // OPA
    OPA_URL: Joi.string().uri().default('http://localhost:8181'),
    
    // Telemetry
    TELEMETRY_ENABLED: Joi.boolean().default(true),
    METRICS_PORT: Joi.number().default(9090),
    JAEGER_ENDPOINT: Joi.string().uri().optional(),
    
    // CORS
    CORS_ORIGINS: Joi.string().default('http://localhost:3000'),
    
    // API Gateway
    API_GATEWAY_URL: Joi.string().uri().default('http://localhost:8080'),
    API_GATEWAY_KEY: Joi.string().optional(),
    
    // Feature Flags
    FEATURE_WEBHOOKS: Joi.boolean().default(true),
    FEATURE_CONNECTORS: Joi.boolean().default(true),
    FEATURE_TRANSFORMS: Joi.boolean().default(true),
    FEATURE_AUDIT: Joi.boolean().default(true),
    FEATURE_METRICS: Joi.boolean().default(true),
  });

  const { error, value } = schema.validate(config, {
    abortEarly: false,
    allowUnknown: true,
  });

  if (error) {
    throw new Error(`Config validation error: ${error.message}`);
  }

  return value;
};