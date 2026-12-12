export class SendTemplateEmailCommand {
  constructor(
    public readonly templateId: string,
    public readonly companyId: string,
    public readonly performedBy: string,
    public readonly recipientName: string,
    public readonly recipientEmail: string,
    public readonly designation?: string,
    public readonly salary?: string,
    public readonly joiningDate?: string,
    public readonly subject?: string,
    public readonly message?: string,
    public readonly lastWorkingDate?: string,
  ) {}
}
