import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { SendTemplateEmailCommand } from './SendTemplateEmailCommand';
import { Result } from '../../../../../../kernel/result/Result';
import { ITemplateRepository } from '../../../domain/repositories/ITemplateRepository';
import { AutomaticResolverService } from '../../../domain/services/AutomaticResolverService';
import { DocxGeneratorStrategy } from '../../../infrastructure/generators/DocxGeneratorStrategy';
import { HtmlConverterService } from '../../../infrastructure/services/HtmlConverterService';
import { PdfConverterService } from '../../../infrastructure/services/PdfConverterService';
import { StorageFactory } from '../../../../../../infrastructure/storage/StorageFactory';
import { PrismaEntityDataProvider } from '../../../infrastructure/data/PrismaEntityDataProvider';
import {
  RecipientOverrideDataProvider,
  escapeHtml,
  renderTemplateVersion,
  selectTemplateVersion,
} from '../../../infrastructure/services/TemplateRenderHelper';
import { MailService } from '../../../../../../infrastructure/mail/mail.service';

export interface SendTemplateEmailResponseDto {
  messageId: string;
  previewUrl: string | null;
  isTestEmail: boolean;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  filename: string;
  templateName: string;
  versionUsed: string;
}

@CommandHandler(SendTemplateEmailCommand)
@Injectable()
export class SendTemplateEmailHandler
  implements ICommandHandler<SendTemplateEmailCommand>
{
  private readonly logger = new Logger(SendTemplateEmailHandler.name);

  constructor(
    @Inject('ITemplateRepository')
    private readonly templateRepo: ITemplateRepository,
    private readonly automaticResolver: AutomaticResolverService,
    private readonly docxGenerator: DocxGeneratorStrategy,
    private readonly htmlConverter: HtmlConverterService,
    private readonly pdfConverter: PdfConverterService,
    private readonly storageFactory: StorageFactory,
    private readonly liveDataProvider: PrismaEntityDataProvider,
    private readonly mailService: MailService,
  ) {}

  async execute(
    command: SendTemplateEmailCommand,
  ): Promise<Result<SendTemplateEmailResponseDto>> {
    try {
      const template = await this.templateRepo.findById(command.templateId);
      if (!template || template.isDeleted || template.companyId !== command.companyId) {
        return Result.fail('Template not found or unauthorized.');
      }

      const activeVersion = selectTemplateVersion(template);
      if (!activeVersion) {
        return Result.fail(
          'Template has no saved version yet. Please upload or create template content first.',
        );
      }

      const recipientName = command.recipientName.trim();
      const recipientEmail = command.recipientEmail.trim();

      const dataProvider = new RecipientOverrideDataProvider(
        {
          recipientName,
          recipientEmail,
          designation: command.designation,
          salary: command.salary,
          joiningDate: command.joiningDate,
          lastWorkingDate: command.lastWorkingDate,
        },
        this.liveDataProvider,
      );

      this.logger.log(
        `Rendering template="${template.name}" version=v${activeVersion.versionNumber} (${activeVersion.contentType}) for recipient="${recipientName}" <${recipientEmail}>`,
      );

      const rendered = await renderTemplateVersion({
        version: activeVersion,
        companyId: command.companyId,
        dataProvider,
        format: 'PDF',
        deps: {
          automaticResolver: this.automaticResolver,
          docxGenerator: this.docxGenerator,
          htmlConverter: this.htmlConverter,
          pdfConverter: this.pdfConverter,
          storageFactory: this.storageFactory,
        },
      });

      if (!rendered.pdfBuffer || rendered.pdfBuffer.length === 0) {
        return Result.fail('Failed to generate PDF document from template.');
      }

      const companyName =
        (await this.liveDataProvider.getCompanyName({
          companyId: command.companyId,
        })) || 'Our Company';

      const safeTemplate = template.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const safeRecipient = recipientName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const filename = `${safeTemplate || 'Document'}_${safeRecipient || 'Recipient'}.pdf`;

      const subject =
        command.subject?.trim() || `${template.name} - ${companyName}`;

      const bodyParagraph = command.message?.trim()
        ? escapeHtml(command.message.trim()).replace(/\n/g, '<br/>')
        : `Please find attached your <strong>${escapeHtml(template.name)}</strong> from <strong>${escapeHtml(companyName)}</strong>.`;

      const emailHtml = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
          <p>Dear ${escapeHtml(recipientName)},</p>
          <p>${bodyParagraph}</p>
          <p style="margin-top: 24px;">Best regards,<br/><strong>${escapeHtml(companyName)} HR Team</strong></p>
        </div>
      `;

      const mailResult = await this.mailService.sendMail({
        to: recipientEmail,
        subject,
        html: emailHtml,
        text: `Dear ${recipientName},\n\nPlease find attached your ${template.name} from ${companyName}.\n\nBest regards,\n${companyName} HR Team`,
        attachments: [
          {
            filename,
            content: rendered.pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
      });

      return Result.ok<SendTemplateEmailResponseDto>({
        ...mailResult,
        recipientName,
        recipientEmail,
        subject,
        filename,
        templateName: template.name,
        versionUsed: `v${activeVersion.versionNumber} (${activeVersion.status})`,
      });
    } catch (err: any) {
      this.logger.error(`Failed to send template email: ${err.message}`);
      return Result.fail(err.message || 'Failed to send template email.');
    }
  }
}
