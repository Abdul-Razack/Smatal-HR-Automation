import { Injectable } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DeleteTemplateCommand } from './DeleteTemplateCommand';
import { PrismaService } from '../../../../../../infrastructure/database/prisma.service';
import { Result } from '../../../../../../kernel/result/Result';
import { TemplateStatus } from '../../../domain/enums/DocumentEnums';

@CommandHandler(DeleteTemplateCommand)
@Injectable()
export class DeleteTemplateHandler
  implements ICommandHandler<DeleteTemplateCommand, Result<void>>
{
  constructor(private readonly prisma: PrismaService) {}

  async execute(command: DeleteTemplateCommand): Promise<Result<void>> {
    try {
      const template = await this.prisma.template.findUnique({
        where: { id: command.templateId },
      });

      if (!template || template.isDeleted) {
        return Result.fail<void>('Template not found.');
      }

      if (template.companyId !== command.companyId) {
        return Result.fail<void>('Template does not belong to this company.');
      }

      const now = new Date();
      await this.prisma.$transaction([
        this.prisma.templateVersion.updateMany({
          where: { templateId: command.templateId, isDeleted: false },
          data: {
            isDeleted: true,
            deletedAt: now,
            deletedBy: command.performedBy,
            updatedBy: command.performedBy,
          },
        }),
        this.prisma.template.update({
          where: { id: command.templateId },
          data: {
            isDeleted: true,
            deletedAt: now,
            deletedBy: command.performedBy,
            status: TemplateStatus.ARCHIVED,
            updatedBy: command.performedBy,
          },
        }),
      ]);

      return Result.ok<void>();
    } catch (error: any) {
      return Result.fail<void>(error.message || 'Failed to delete template.');
    }
  }
}
