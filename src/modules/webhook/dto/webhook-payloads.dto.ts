import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SnykVulnerabilityDto {
  @ApiProperty({ example: 'SNYK-JS-LODASH-590103' })
  id: string;

  @ApiProperty({ example: 'Prototype Pollution' })
  title: string;

  @ApiProperty({ example: 'high' })
  severity: string;

  @ApiProperty({ example: 'lodash' })
  package: string;

  @ApiProperty({ example: '4.17.15' })
  version: string;
}

export class SnykWebhookDto {
  @ApiProperty({ example: 'project_snapshot' })
  event: string;

  @ApiProperty({ example: 'abc-123-def-456' })
  projectId: string;

  @ApiProperty({ example: 'my-app' })
  projectName: string;

  @ApiProperty({ type: [SnykVulnerabilityDto] })
  vulnerabilities: SnykVulnerabilityDto[];
}

export class SlackEventDto {
  @ApiProperty({ example: 'message' })
  type: string;

  @ApiProperty({ example: 'C1234567890' })
  channel: string;

  @ApiProperty({ example: 'U1234567890' })
  user: string;

  @ApiProperty({ example: 'Hello, World!' })
  text: string;

  @ApiProperty({ example: '1234567890.123456' })
  ts: string;
}

export class SlackWebhookDto {
  @ApiProperty({ example: 'event_callback' })
  type: string;

  @ApiProperty({ example: 'T1234567890' })
  team_id: string;

  @ApiProperty({ type: SlackEventDto })
  event: SlackEventDto;
}

export class JiraIssueDto {
  @ApiProperty({ example: 'PROJ-123' })
  key: string;

  @ApiProperty({ example: 'Bug in login' })
  summary: string;

  @ApiProperty({ example: 'Task' })
  issueType: string;

  @ApiProperty({ example: 'Open' })
  status: string;
}

export class JiraWebhookDto {
  @ApiProperty({ example: 'jira:issue_created' })
  webhookEvent: string;

  @ApiProperty({ type: JiraIssueDto })
  issue: JiraIssueDto;
}

export class GitlabProjectDto {
  @ApiProperty({ example: 123456 })
  id: number;

  @ApiProperty({ example: 'my-project' })
  name: string;

  @ApiProperty({ example: 'https://gitlab.com/user/my-project' })
  web_url: string;
}

export class GitlabWebhookDto {
  @ApiProperty({ example: 'push' })
  object_kind: string;

  @ApiProperty({ example: 'refs/heads/main' })
  ref: string;

  @ApiProperty({ type: GitlabProjectDto })
  project: GitlabProjectDto;
}

export class TrivyVulnerabilityDto {
  @ApiProperty({ example: 'CVE-2023-12345' })
  vulnerabilityID: string;

  @ApiProperty({ example: 'HIGH' })
  severity: string;

  @ApiProperty({ example: 'openssl' })
  pkgName: string;

  @ApiProperty({ example: '1.1.1' })
  installedVersion: string;

  @ApiProperty({ example: '1.1.2' })
  fixedVersion: string;
}

export class TrivyWebhookDto {
  @ApiProperty({ example: 'my-image:latest' })
  artifactName: string;

  @ApiProperty({ example: 'container_scanning' })
  artifactType: string;

  @ApiProperty({ type: [TrivyVulnerabilityDto] })
  vulnerabilities: TrivyVulnerabilityDto[];
}

export class GenericWebhookDto {
  @ApiProperty({ 
    description: 'Generic webhook payload',
    example: { event: 'custom_event', data: { key: 'value' } }
  })
  payload: any;
}
