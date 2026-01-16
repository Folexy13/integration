import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule } from '@nestjs/config';
import { GitHubAppController } from './controller';
import { GitHubAppService } from './service';
import { Integration, IntegrationSchema } from '@/modules/integration/schemas/integration.schema';
import { SecurityModule } from '@/modules/security/security.module';

@Module({
  imports: [
    ConfigModule,
    MongooseModule.forFeature([
      { name: Integration.name, schema: IntegrationSchema },
    ]),
    SecurityModule,
  ],
  controllers: [GitHubAppController],
  providers: [GitHubAppService],
  exports: [GitHubAppService],
})
export class GitHubAppModule {}
