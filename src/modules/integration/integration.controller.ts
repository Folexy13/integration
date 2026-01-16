import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { IntegrationService } from './integration.service';
import { Integration } from './schemas/integration.schema';

@ApiTags('integrations')
@Controller('integrations')
export class IntegrationController {
  constructor(private readonly integrationService: IntegrationService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new integration' })
  @ApiResponse({ status: 201, description: 'Integration created successfully' })
  async create(
    @Body() createDto: Partial<Integration>,
    @Body('tenantId') tenantId: string,
  ): Promise<Integration> {
    return this.integrationService.create(tenantId, createDto);
  }

  @Get()
  @ApiOperation({ summary: 'List all integrations for a tenant' })
  async findAll(@Body('tenantId') tenantId: string): Promise<Integration[]> {
    return this.integrationService.findByTenant(tenantId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get integration by ID' })
  async findOne(
    @Param('id') id: string,
    @Body('tenantId') tenantId: string,
  ): Promise<Integration> {
    return this.integrationService.findById(id, tenantId);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update an integration' })
  async update(
    @Param('id') id: string,
    @Body() updateDto: Partial<Integration>,
    @Body('tenantId') tenantId: string,
  ): Promise<Integration> {
    return this.integrationService.update(id, tenantId, updateDto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an integration' })
  async delete(
    @Param('id') id: string,
    @Body('tenantId') tenantId: string,
  ): Promise<void> {
    return this.integrationService.delete(id, tenantId);
  }

  @Post(':id/test')
  @ApiOperation({ summary: 'Test integration connection' })
  async test(
    @Param('id') id: string,
    @Body('tenantId') tenantId: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.integrationService.testConnection(id, tenantId);
  }
}