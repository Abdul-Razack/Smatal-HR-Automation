import { Injectable, Inject, Logger } from '@nestjs/common';
import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { PreviewTemplateQuery } from './PreviewTemplateQuery';
import { Result } from '../../../../../../kernel/result/Result';
import { ITemplateRepository } from '../../../domain/repositories/ITemplateRepository';
import { AutomaticResolverService } from '../../../domain/services/AutomaticResolverService';
import { DocxGeneratorStrategy } from '../../../infrastructure/generators/DocxGeneratorStrategy';
import { HtmlConverterService } from '../../../infrastructure/services/HtmlConverterService';
import { PdfConverterService } from '../../../infrastructure/services/PdfConverterService';
import { PreviewResponseDto } from '../../../presentation/dtos/PreviewResponseDto';
import { StorageFactory } from '../../../../../../infrastructure/storage/StorageFactory';
import { PrismaEntityDataProvider } from '../../../infrastructure/data/PrismaEntityDataProvider';
import { PreviewDataProvider } from '../../../infrastructure/data/PreviewDataProvider';
import {
  renderTemplateVersion,
  selectTemplateVersion,
} from '../../../infrastructure/services/TemplateRenderHelper';

@QueryHandler(PreviewTemplateQuery)
@Injectable()
export class PreviewTemplateHandler implements IQueryHandler<PreviewTemplateQuery> {
  private readonly logger = new Logger(PreviewTemplateHandler.name);

  constructor(
    @Inject('ITemplateRepository')
    private readonly templateRepo: ITemplateRepository,
    private readonly automaticResolver: AutomaticResolverService,
    private readonly docxGenerator: DocxGeneratorStrategy,
    private readonly htmlConverter: HtmlConverterService,
    private readonly pdfConverter: PdfConverterService,
    private readonly storageFactory: StorageFactory,
    private readonly liveDataProvider: PrismaEntityDataProvider,
  ) {}

  async execute(query: PreviewTemplateQuery): Promise<Result<PreviewResponseDto>> {
    try {
      const template = await this.templateRepo.findById(query.templateId);
      if (!template || template.companyId !== query.companyId) {
        return Result.fail('Template not found or unauthorized.');
      }

      const activeVersion = selectTemplateVersion(template);
      if (!activeVersion) {
        return Result.fail('No template version found.');
      }

      const dataProvider = new PreviewDataProvider(query.mode, this.liveDataProvider);
      const rendered = await renderTemplateVersion({
        version: activeVersion,
        companyId: query.companyId,
        dataProvider,
        format: query.format,
        candidateId: query.candidateId,
        employeeId: query.employeeId,
        deps: {
          automaticResolver: this.automaticResolver,
          docxGenerator: this.docxGenerator,
          htmlConverter: this.htmlConverter,
          pdfConverter: this.pdfConverter,
          storageFactory: this.storageFactory,
        },
      });

      return Result.ok<PreviewResponseDto>(rendered);
    } catch (err: any) {
      this.logger.error(`Preview failed: ${err.message}`);
      return Result.fail(err.message);
    }
  }
}
