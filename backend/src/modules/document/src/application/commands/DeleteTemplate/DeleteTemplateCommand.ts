export class DeleteTemplateCommand {
  constructor(
    public readonly templateId: string,
    public readonly companyId: string,
    public readonly performedBy: string,
  ) {}
}
