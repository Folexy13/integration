import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsObject, IsOptional, IsArray, IsNumber } from 'class-validator';

export class GithubRepositoryDto {
  @ApiProperty({ example: 123456789 })
  id: number;

  @ApiProperty({ example: 'octocat/hello-world' })
  full_name: string;

  @ApiProperty({ example: 'https://github.com/octocat/hello-world' })
  html_url: string;
}

export class GithubUserDto {
  @ApiProperty({ example: 'octocat' })
  login: string;

  @ApiProperty({ example: 123456 })
  id: number;

  @ApiProperty({ example: 'https://github.com/octocat' })
  html_url: string;
}

export class GithubPushWebhookDto {
  @ApiProperty({ example: 'refs/heads/main' })
  ref: string;

  @ApiProperty({ example: 'abc123def456' })
  before: string;

  @ApiProperty({ example: 'def456ghi789' })
  after: string;

  @ApiProperty({ type: GithubRepositoryDto })
  repository: GithubRepositoryDto;

  @ApiProperty({ type: GithubUserDto })
  pusher: GithubUserDto;

  @ApiProperty({ type: [Object] })
  commits: any[];
}

export class GithubPullRequestDto {
  @ApiProperty({ example: 1 })
  number: number;

  @ApiProperty({ example: 'open' })
  state: string;

  @ApiProperty({ example: 'Fix bug in authentication' })
  title: string;

  @ApiProperty({ type: GithubUserDto })
  user: GithubUserDto;

  @ApiProperty({ example: 'https://github.com/octocat/hello-world/pull/1' })
  html_url: string;
}

export class GithubPullRequestWebhookDto {
  @ApiProperty({ example: 'opened' })
  action: string;

  @ApiProperty({ type: GithubPullRequestDto })
  pull_request: GithubPullRequestDto;

  @ApiProperty({ type: GithubRepositoryDto })
  repository: GithubRepositoryDto;

  @ApiProperty({ type: GithubUserDto })
  sender: GithubUserDto;
}

export class GithubIssueDto {
  @ApiProperty({ example: 1 })
  number: number;

  @ApiProperty({ example: 'Bug: Login not working' })
  title: string;

  @ApiProperty({ example: 'open' })
  state: string;

  @ApiProperty({ type: GithubUserDto })
  user: GithubUserDto;
}

export class GithubIssueWebhookDto {
  @ApiProperty({ example: 'opened' })
  action: string;

  @ApiProperty({ type: GithubIssueDto })
  issue: GithubIssueDto;

  @ApiProperty({ type: GithubRepositoryDto })
  repository: GithubRepositoryDto;

  @ApiProperty({ type: GithubUserDto })
  sender: GithubUserDto;
}

export class GithubWebhookPayloadDto {
  @ApiPropertyOptional({ 
    description: 'Webhook payload - varies by event type',
    oneOf: [
      { $ref: '#/components/schemas/GithubPushWebhookDto' },
      { $ref: '#/components/schemas/GithubPullRequestWebhookDto' },
      { $ref: '#/components/schemas/GithubIssueWebhookDto' },
    ]
  })
  @IsObject()
  @IsOptional()
  payload?: GithubPushWebhookDto | GithubPullRequestWebhookDto | GithubIssueWebhookDto | any;
}
