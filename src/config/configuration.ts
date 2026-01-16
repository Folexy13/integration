export default () => ({
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // API Gateway Configuration
  apiGateway: {
    baseUrl: process.env.API_GATEWAY_URL || 'http://localhost:8080',
    apiKey: process.env.API_GATEWAY_KEY,
  },

  // Database Configuration
  database: {
    mongodb: {
      uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/hayrok-integration',
    },
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0', 10),
    },
  },

  // Kafka Configuration
  kafka: {
    clientId: process.env.KAFKA_CLIENT_ID || 'hayrok-integration-services',
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    groupId: process.env.KAFKA_GROUP_ID || 'integration-services-group',
    ssl: process.env.KAFKA_SSL === 'true',
    sasl: process.env.KAFKA_SASL_USERNAME ? {
      mechanism: 'plain',
      username: process.env.KAFKA_SASL_USERNAME,
      password: process.env.KAFKA_SASL_PASSWORD,
    } : undefined,
    topics: {
      scanCreated: 'scan.created',
      findingValidated: 'finding.validated',
      scoreUpdated: 'score.updated',
      riskUpdated: 'risk.updated',
      reportReady: 'report.ready',
      scaIngested: 'sca.ingested',
      integrationInbound: 'integration.inbound',
      integrationOutbound: 'integration.outbound',
      integrationEvent: 'integration.event',
      integrationUpdated: 'integration.updated',
      dlq: 'integration.dlq',
      retry1m: 'integration.retry.1m',
      retry5m: 'integration.retry.5m',
      retry30m: 'integration.retry.30m',
    },
  },

  // AWS Configuration
  aws: {
    region: process.env.AWS_REGION || 'us-east-1',
    s3: {
      bucket: process.env.S3_BUCKET || 'hayrok-integration-payloads',
      region: process.env.S3_REGION || process.env.AWS_REGION || 'us-east-1',
    },
    secretsManager: {
      region: process.env.SECRETS_MANAGER_REGION || process.env.AWS_REGION || 'us-east-1',
    },
    kms: {
      keyId: process.env.KMS_KEY_ID,
      region: process.env.KMS_REGION || process.env.AWS_REGION || 'us-east-1',
    },
  },

  // OpenSearch Configuration
  opensearch: {
    node: process.env.OPENSEARCH_NODE || 'http://localhost:9200',
    username: process.env.OPENSEARCH_USERNAME || 'admin',
    password: process.env.OPENSEARCH_PASSWORD || 'admin',
    index: {
      integrationEvents: 'integration-events',
      auditLogs: 'audit-logs',
    },
  },

  // Security Configuration
  security: {
    jwt: {
      secret: process.env.JWT_SECRET || 'change-this-secret-in-production',
      expiresIn: process.env.JWT_EXPIRES_IN || '1h',
    },
    encryption: {
      algorithm: 'aes-256-gcm',
      key: process.env.ENCRYPTION_KEY || 'change-this-32-character-key-in-production!!!!!',
    },
    webhookSecrets: {
      snyk: process.env.WEBHOOK_SECRET_SNYK,
      github: process.env.WEBHOOK_SECRET_GITHUB,
      gitlab: process.env.WEBHOOK_SECRET_GITLAB,
      jira: process.env.WEBHOOK_SECRET_JIRA,
      slack: process.env.WEBHOOK_SECRET_SLACK,
    },
  },

  // Rate Limiting
  rateLimit: {
    ttl: parseInt(process.env.RATE_LIMIT_TTL || '60', 10),
    limit: parseInt(process.env.RATE_LIMIT_MAX || '100', 10),
  },

  // Connector Configuration
  connectors: {
    jira: {
      baseUrl: process.env.JIRA_BASE_URL,
      email: process.env.JIRA_EMAIL,
      apiToken: process.env.JIRA_API_TOKEN,
    },
    slack: {
      token: process.env.SLACK_BOT_TOKEN,
      signingSecret: process.env.SLACK_SIGNING_SECRET,
    },
    github: {
      token: process.env.GITHUB_TOKEN,
      webhookSecret: process.env.GITHUB_WEBHOOK_SECRET,
    },
    gitlab: {
      token: process.env.GITLAB_TOKEN,
      webhookSecret: process.env.GITLAB_WEBHOOK_SECRET,
    },
    servicenow: {
      instance: process.env.SERVICENOW_INSTANCE,
      username: process.env.SERVICENOW_USERNAME,
      password: process.env.SERVICENOW_PASSWORD,
    },
    email: {
      smtp: {
        host: process.env.SMTP_HOST || 'localhost',
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      },
      from: process.env.EMAIL_FROM || 'noreply@hayrok.com',
    },
  },

  // OPA (Open Policy Agent) Configuration
  opa: {
    url: process.env.OPA_URL || 'http://localhost:8181',
    policyPath: '/v1/data/hayrok/integration/allow',
  },

  // Telemetry Configuration
  telemetry: {
    enabled: process.env.TELEMETRY_ENABLED !== 'false',
    serviceName: 'hayrok-integration-services',
    exporters: {
      prometheus: {
        port: parseInt(process.env.METRICS_PORT || '9090', 10),
      },
      jaeger: {
        endpoint: process.env.JAEGER_ENDPOINT || 'http://localhost:14268/api/traces',
      },
    },
  },

  // CORS Configuration
  cors: {
    origins: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
  },

  // Feature Flags
  features: {
    enableWebhooks: process.env.FEATURE_WEBHOOKS !== 'false',
    enableConnectors: process.env.FEATURE_CONNECTORS !== 'false',
    enableTransforms: process.env.FEATURE_TRANSFORMS !== 'false',
    enableAudit: process.env.FEATURE_AUDIT !== 'false',
    enableMetrics: process.env.FEATURE_METRICS !== 'false',
  },
});