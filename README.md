# Hayrok Integration Services

A secure, multi-tenant, event-driven integration fabric for connecting the Hayrok platform with external tools and services.

## 🚀 Features

- **Multi-Tenant Architecture**: Complete isolation between tenants with per-tenant configurations
- **Event-Driven Processing**: Kafka-based asynchronous message processing
- **Secure Webhook Ingestion**: Signature verification and replay protection
- **Flexible Connectors**: Support for Jira, Slack, GitHub, GitLab, ServiceNow, and more
- **Transform Engine**: JSONata-based data transformation and normalization
- **Policy-Based Authorization**: OPA (Open Policy Agent) for fine-grained access control
- **Comprehensive Observability**: OpenTelemetry, Prometheus metrics, and distributed tracing
- **Resilient Processing**: Circuit breakers, exponential backoff, and dead letter queues

## 📋 Table of Contents

- [Architecture](#architecture)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [API Documentation](#api-documentation)
- [Development](#development)
- [Deployment](#deployment)
- [Monitoring](#monitoring)
- [Security](#security)
- [Contributing](#contributing)

## 🏗️ Architecture

The system consists of several key components:

```
┌─────────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Cloudflare    │────▶│    Envoy     │────▶│  Integration    │
│      WAF        │     │   Gateway    │     │   Services      │
└─────────────────┘     │  Port: 10000 │     │   Port: 7000    │
                        └──────────────┘     └─────────────────┘
                                │                      │
                                ▼                      ▼
                        ┌──────────────┐     ┌─────────────────┐
                        │     OPA      │     │     Kafka       │
                        │   Policies   │     │  Event Spine    │
                        └──────────────┘     └─────────────────┘
```

### Key Services

- **Envoy Gateway (Port 10000)**: API gateway with JWT auth, rate limiting, and routing
- **Integration Services (Port 7000)**: Core NestJS application handling business logic
- **Kafka**: Event streaming platform for asynchronous processing
- **MongoDB**: Storage for configurations and integration state
- **OpenSearch**: Centralized logging and event storage
- **MinIO/S3**: Payload archival and large file storage

## 🚀 Quick Start

### Prerequisites

- Docker & Docker Compose
- Node.js 20+ (for local development)
- Git

### Running with Docker Compose

1. Clone the repository:
```bash
git clone https://github.com/hayrok/integration-services.git
cd integration-services
```

2. Start all services:
```bash
docker-compose up -d
```

3. Verify services are running:
```bash
docker-compose ps
```

4. Access the services:
- **API Gateway**: http://localhost:10000
- **Integration API**: http://localhost:7000
- **API Documentation**: http://localhost:7000/api/docs
- **Kafka UI**: http://localhost:8080
- **OpenSearch Dashboards**: http://localhost:5601
- **Grafana**: http://localhost:3001
- **Jaeger UI**: http://localhost:16686

### Local Development

1. Install dependencies:
```bash
npm install
```

2. Start infrastructure services:
```bash
docker-compose up -d mongodb redis kafka opensearch minio opa envoy
```

3. Configure environment:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. Run the application:
```bash
# Development mode with hot reload
npm run start:dev

# Production build
npm run build
npm run start:prod
```

## ⚙️ Configuration

### Environment Variables

Key environment variables:

```env
# Application
NODE_ENV=development
PORT=7000

# Database
MONGODB_URI=mongodb://localhost:27017/hayrok-integration

# Kafka
KAFKA_BROKERS=localhost:9092
KAFKA_CLIENT_ID=hayrok-integration-services

# Security
JWT_SECRET=your-secret-key-min-32-chars
ENCRYPTION_KEY=your-32-character-encryption-key

# AWS/S3
AWS_REGION=us-east-1
S3_BUCKET=hayrok-integration-payloads

# Connectors (optional)
JIRA_BASE_URL=https://your-domain.atlassian.net
SLACK_BOT_TOKEN=xoxb-your-token
GITHUB_TOKEN=ghp_your-token
```

See [.env.example](.env.example) for complete configuration options.

## 📚 API Documentation

### Webhook Endpoints

Receive webhooks from external services:

```http
POST /webhooks/github
POST /webhooks/snyk
POST /webhooks/jira
POST /webhooks/slack
POST /webhooks/gitlab
POST /webhooks/trivy
POST /webhooks/dependabot
```

### Integration Management

```http
# List integrations
GET /integrations

# Create integration
POST /integrations

# Update integration
PUT /integrations/:id

# Delete integration
DELETE /integrations/:id

# Test integration
POST /integrations/:id/test
```

### Command Execution

```http
# Create ticket
POST /cmd/ticket

# Send notification
POST /cmd/chat

# Update CI/CD status
POST /cmd/ci-status
```

### Health & Monitoring

```http
# Health check
GET /health

# Readiness check
GET /health/ready

# Metrics (Prometheus format)
GET /metrics
```

Full API documentation available at http://localhost:7000/api/docs when running locally.

## 🛠️ Development

### Project Structure

```
src/
├── common/              # Shared utilities and decorators
├── config/              # Configuration management
├── modules/
│   ├── webhook/         # Webhook ingestion
│   ├── connector/       # External service connectors
│   ├── transform/       # Data transformation engine
│   ├── kafka/           # Event processing
│   ├── security/        # Authentication & encryption
│   ├── audit/           # Audit logging
│   └── health/          # Health checks
└── main.ts              # Application entry point
```

### Adding a New Webhook Provider

1. Create handler in `src/modules/webhook/handlers/`
2. Implement signature verification
3. Add transformation logic
4. Register in webhook module

See [IMPLEMENTATION_GUIDELINES.md](IMPLEMENTATION_GUIDELINES.md) for detailed instructions.

### Testing

```bash
# Unit tests
npm test

# Integration tests
npm run test:e2e

# Test coverage
npm run test:cov

# Load testing with k6
k6 run scripts/load-test.js
```

## 🚢 Deployment

### Docker Build

```bash
# Build image
docker build -t hayrok/integration-services:latest .

# Run container
docker run -p 7000:7000 \
  -e NODE_ENV=production \
  -e MONGODB_URI=mongodb://... \
  hayrok/integration-services:latest
```

### Kubernetes Deployment

```bash
# Apply configurations
kubectl apply -f k8s/

# Check deployment status
kubectl rollout status deployment/integration-services -n integration

# View logs
kubectl logs -f deployment/integration-services -n integration
```

### CI/CD Pipeline

The project includes GitHub Actions workflows for:
- Automated testing on pull requests
- Docker image building and pushing
- Kubernetes deployment to EKS

See `.github/workflows/` for pipeline configurations.

## 📊 Monitoring

### Metrics

Prometheus metrics available at `/metrics`:
- Request rate and latency
- Error rates by endpoint
- Kafka consumer lag
- External service health

### Logging

Structured JSON logging with correlation IDs:
```json
{
  "timestamp": "2025-10-31T10:00:00.000Z",
  "level": "info",
  "service": "WebhookService",
  "message": "Webhook processed",
  "correlationId": "abc-123",
  "tenantId": "tenant-456",
  "provider": "github"
}
```

### Distributed Tracing

OpenTelemetry integration with Jaeger for request tracing across services.

### Dashboards

Pre-configured Grafana dashboards for:
- Service health overview
- Webhook processing metrics
- Connector performance
- Error analysis

## 🔒 Security

### Authentication & Authorization

- **JWT Authentication**: All API requests require valid JWT tokens
- **mTLS Support**: Certificate-based authentication for service-to-service
- **OPA Policies**: Fine-grained authorization rules
- **API Keys**: Secondary authentication for webhook endpoints

### Data Protection

- **Encryption at Rest**: All sensitive data encrypted using AES-256-GCM
- **KMS Integration**: AWS KMS for key management
- **Secrets Management**: AWS Secrets Manager for credential storage
- **TLS Everywhere**: All network communication encrypted

### Webhook Security

- **Signature Verification**: HMAC validation for all webhooks
- **Replay Protection**: Timestamp validation and nonce checking
- **Rate Limiting**: Per-tenant and per-endpoint limits
- **IP Allowlisting**: Optional IP restrictions for production

## 🤝 Contributing

We welcome contributions! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

### Development Workflow

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

### Code Style

- Follow NestJS best practices
- Use TypeScript strict mode
- Write comprehensive tests
- Document complex logic

## 📄 License

Copyright © 2025 Hayrok. All rights reserved.

## 🆘 Support

- **Documentation**: [https://docs.hayrok.com/integration](https://docs.hayrok.com/integration)
- **Issues**: [GitHub Issues](https://github.com/hayrok/integration-services/issues)
- **Email**: support@hayrok.com
- **Slack**: #integration-services

## 🎯 Roadmap

- [ ] GraphQL API support
- [ ] Additional connectors (PagerDuty, Datadog, Splunk)
- [ ] Webhook replay UI
- [ ] Self-service integration builder
- [ ] Advanced transform templates
- [ ] Multi-region deployment

## 📈 Performance

- **Throughput**: 10,000+ webhooks/minute
- **Latency**: P95 < 100ms for webhook ingestion
- **Availability**: 99.9% SLA
- **Scalability**: Horizontal scaling with Kubernetes

## 🏆 Acknowledgments

Built with:
- [NestJS](https://nestjs.com/)
- [Apache Kafka](https://kafka.apache.org/)
- [Envoy Proxy](https://www.envoyproxy.io/)
- [Open Policy Agent](https://www.openpolicyagent.org/)
- [OpenTelemetry](https://opentelemetry.io/)

---

Made with ❤️ by the Hayrok Team