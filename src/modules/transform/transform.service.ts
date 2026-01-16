import { Injectable, Logger } from '@nestjs/common';
import * as Handlebars from 'handlebars';

@Injectable()
export class TransformService {
  private readonly logger = new Logger(TransformService.name);
  private compiledTemplates = new Map<string, HandlebarsTemplateDelegate>();

  constructor() {
    this.registerHelpers();
  }

  private registerHelpers() {
    // Register common Handlebars helpers
    Handlebars.registerHelper('json', (context) => {
      return JSON.stringify(context, null, 2);
    });

    Handlebars.registerHelper('date', (date) => {
      return new Date(date).toISOString();
    });

    Handlebars.registerHelper('uppercase', (str) => {
      return str?.toUpperCase();
    });

    Handlebars.registerHelper('lowercase', (str) => {
      return str?.toLowerCase();
    });

    Handlebars.registerHelper('eq', (a, b) => {
      return a === b;
    });

    Handlebars.registerHelper('ne', (a, b) => {
      return a !== b;
    });
  }

  renderTemplate(templateString: string, context: any): string {
    try {
      let template = this.compiledTemplates.get(templateString);
      
      if (!template) {
        template = Handlebars.compile(templateString);
        this.compiledTemplates.set(templateString, template);
      }

      const result = template(context);
      this.logger.debug('Template rendering completed');
      return result;
    } catch (error) {
      this.logger.error('Template rendering failed', error);
      throw error;
    }
  }

  // Transform GitHub webhook to standard format
  transformGitHubWebhook(payload: any, eventType: string): any {
    const baseTransform = {
      provider: 'github',
      eventType,
      timestamp: new Date().toISOString(),
    };

    switch (eventType) {
      case 'push':
        return {
          ...baseTransform,
          repository: payload.repository?.full_name,
          branch: payload.ref?.replace('refs/heads/', ''),
          commits: payload.commits?.map((c: any) => ({
            id: c.id,
            message: c.message,
            author: c.author?.name,
            timestamp: c.timestamp,
          })),
          pusher: payload.pusher?.name,
        };

      case 'pull_request':
        return {
          ...baseTransform,
          repository: payload.repository?.full_name,
          action: payload.action,
          pullRequest: {
            number: payload.pull_request?.number,
            title: payload.pull_request?.title,
            state: payload.pull_request?.state,
            author: payload.pull_request?.user?.login,
            url: payload.pull_request?.html_url,
          },
        };

      case 'issues':
        return {
          ...baseTransform,
          repository: payload.repository?.full_name,
          action: payload.action,
          issue: {
            number: payload.issue?.number,
            title: payload.issue?.title,
            state: payload.issue?.state,
            author: payload.issue?.user?.login,
            url: payload.issue?.html_url,
          },
        };

      default:
        return {
          ...baseTransform,
          data: payload,
        };
    }
  }

  // Transform GitLab webhook to standard format
  transformGitLabWebhook(payload: any, eventType: string): any {
    const baseTransform = {
      provider: 'gitlab',
      eventType,
      timestamp: new Date().toISOString(),
    };

    switch (eventType) {
      case 'Push Hook':
        return {
          ...baseTransform,
          repository: payload.project?.path_with_namespace,
          branch: payload.ref?.replace('refs/heads/', ''),
          commits: payload.commits?.map((c: any) => ({
            id: c.id,
            message: c.message,
            author: c.author?.name,
            timestamp: c.timestamp,
          })),
          pusher: payload.user_name,
        };

      case 'Merge Request Hook':
        return {
          ...baseTransform,
          repository: payload.project?.path_with_namespace,
          action: payload.object_attributes?.action,
          mergeRequest: {
            iid: payload.object_attributes?.iid,
            title: payload.object_attributes?.title,
            state: payload.object_attributes?.state,
            author: payload.user?.name,
            url: payload.object_attributes?.url,
          },
        };

      case 'Issue Hook':
        return {
          ...baseTransform,
          repository: payload.project?.path_with_namespace,
          action: payload.object_attributes?.action,
          issue: {
            iid: payload.object_attributes?.iid,
            title: payload.object_attributes?.title,
            state: payload.object_attributes?.state,
            author: payload.user?.name,
            url: payload.object_attributes?.url,
          },
        };

      default:
        return {
          ...baseTransform,
          data: payload,
        };
    }
  }

  // Transform Jira webhook to standard format
  transformJiraWebhook(payload: any, eventType: string): any {
    const baseTransform = {
      provider: 'jira',
      eventType,
      timestamp: new Date().toISOString(),
    };

    if (payload.issue) {
      return {
        ...baseTransform,
        issue: {
          key: payload.issue.key,
          summary: payload.issue.fields?.summary,
          status: payload.issue.fields?.status?.name,
          priority: payload.issue.fields?.priority?.name,
          assignee: payload.issue.fields?.assignee?.displayName,
          reporter: payload.issue.fields?.reporter?.displayName,
          project: payload.issue.fields?.project?.key,
        },
        changeLog: payload.changelog,
        user: payload.user?.displayName,
      };
    }

    return {
      ...baseTransform,
      data: payload,
    };
  }

  // Transform Slack webhook to standard format
  transformSlackWebhook(payload: any): any {
    const baseTransform = {
      provider: 'slack',
      timestamp: new Date().toISOString(),
    };

    if (payload.event) {
      return {
        ...baseTransform,
        eventType: payload.event.type,
        channel: payload.event.channel,
        user: payload.event.user,
        text: payload.event.text,
        ts: payload.event.ts,
      };
    }

    if (payload.type === 'interactive_message') {
      return {
        ...baseTransform,
        eventType: 'interactive_message',
        actions: payload.actions,
        user: payload.user?.name,
        channel: payload.channel?.id,
        responseUrl: payload.response_url,
      };
    }

    return {
      ...baseTransform,
      data: payload,
    };
  }

  // Generic transformation using a mapping configuration
  transformWithMapping(data: any, mapping: Record<string, string>): any {
    const result: any = {};

    for (const [targetKey, sourcePath] of Object.entries(mapping)) {
      const value = this.getValueByPath(data, sourcePath);
      if (value !== undefined) {
        this.setValueByPath(result, targetKey, value);
      }
    }

    return result;
  }

  private getValueByPath(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  private setValueByPath(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    const lastKey = keys.pop()!;
    const target = keys.reduce((current, key) => {
      if (!current[key]) {
        current[key] = {};
      }
      return current[key];
    }, obj);
    target[lastKey] = value;
  }
}