import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Observable } from 'rxjs';

@Injectable()
export class WebhookGuard implements CanActivate {
  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    const request = context.switchToHttp().getRequest();
    
    // Check for tenant ID - can come from URL parameter or header
    const tenantId = request.params?.tenantId || request.headers['x-tenant-id'];
    if (!tenantId) {
      throw new UnauthorizedException('Missing tenant ID');
    }

    // Store tenantId in request for later use
    request.tenantId = tenantId;

    // Check for signature header (provider-specific)
    const hasSignature = 
      request.headers['x-hub-signature'] ||
      request.headers['x-hub-signature-256'] ||
      request.headers['x-gitlab-token'] ||
      request.headers['x-atlassian-webhook-signature'] ||
      request.headers['x-slack-signature'] ||
      request.headers['x-webhook-signature'];

    if (!hasSignature) {
      throw new UnauthorizedException('Missing webhook signature');
    }

    return true;
  }
}