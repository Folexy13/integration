import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import {
  HealthCheckService,
  HttpHealthIndicator,
  HealthCheck,
  MongooseHealthIndicator,
} from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private http: HttpHealthIndicator,
    private db: MongooseHealthIndicator,
    private configService: ConfigService,
  ) {}

  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Basic health check' })
  check() {
    return this.health.check([
      () => this.db.pingCheck('mongodb'),
    ]);
  }

  @Get('ready')
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness check for all dependencies' })
  async checkReady() {
    const opensearchNode = this.configService.get<string>('opensearch.node', 'http://localhost:9200');
    
    return this.health.check([
      () => this.db.pingCheck('mongodb'),
      () => this.http.pingCheck('opensearch', opensearchNode),
    ]);
  }

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe' })
  checkLive() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}