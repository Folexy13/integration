import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SCMController } from './scm.controller';
import { Integration, IntegrationSchema } from '../schemas/integration.schema';
import { GitHubOAuthService } from '../providers/github/oauth/service';
import { BitbucketOAuthService } from '../providers/bitbucket/oauth/service';
import { GitHubAppService } from '../providers/github/app/service';
import { SecurityModule } from '@/modules/security/security.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Integration.name, schema: IntegrationSchema },
    ]),
    SecurityModule,
  ],
  controllers: [SCMController],
  providers: [GitHubOAuthService, BitbucketOAuthService, GitHubAppService],
  exports: [GitHubOAuthService, BitbucketOAuthService, GitHubAppService],
})
export class SCMModule {}