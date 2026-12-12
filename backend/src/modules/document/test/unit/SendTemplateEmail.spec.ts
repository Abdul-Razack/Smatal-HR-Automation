import { SendTemplateEmailCommand } from '../../src/application/commands/SendTemplateEmail/SendTemplateEmailCommand';
import { SendTemplateEmailHandler } from '../../src/application/commands/SendTemplateEmail/SendTemplateEmailHandler';
import { AutomaticResolverService } from '../../src/domain/services/AutomaticResolverService';
import { PlaceholderRegistryService } from '../../src/domain/services/PlaceholderRegistryService';
import { TemplateAggregate } from '../../src/domain/aggregates/TemplateAggregate';
import { TemplateVersionEntity } from '../../src/domain/entities/TemplateVersionEntity';
import { TemplateStatus, TemplateVersionStatus } from '../../src/domain/enums/DocumentEnums';
import { Identifier } from '../../../../kernel/domain/Identifier';

describe('SendTemplateEmailHandler', () => {
  it('resolves recipient placeholders, converts HTML to PDF, and calls MailService with PDF attachment', async () => {
    const version = TemplateVersionEntity.create(
      {
        businessId: 'TVER-001',
        templateId: 'tmpl-1',
        versionNumber: 1,
        content:
          '<p>Dear {{candidate.fullName}} ({{employee.personalEmail}}), Welcome to {{company.name}} as {{employee.designation}} at {{employee.offerSalary}} from {{employee.joiningDate}} until {{employee.lastWorkingDate}}!</p>',
        contentType: 'html',
        status: TemplateVersionStatus.PUBLISHED,
        placeholders: [],
        isDeleted: false,
        version: 1,
        createdBy: 'user-1',
        updatedBy: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      new Identifier<string>('ver-1'),
    );

    const template = TemplateAggregate.create(
      {
        businessId: 'TMPL-001',
        companyId: 'comp-1',
        documentTypeId: 'dtype-1',
        name: 'Offer Letter',
        status: TemplateStatus.PUBLISHED,
        versions: [version],
        isDeleted: false,
        version: 1,
        createdBy: 'user-1',
        updatedBy: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      new Identifier<string>('tmpl-1'),
    );

    const templateRepo = {
      findById: jest.fn().mockResolvedValue(template),
    } as any;

    const registryService = new PlaceholderRegistryService({
      fieldDefinition: { findMany: jest.fn().mockResolvedValue([]) },
    } as any);
    const automaticResolver = new AutomaticResolverService(registryService);

    const pdfConverter = {
      convertToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4-MOCK')),
    } as any;

    const liveDataProvider = {
      getCompanyName: jest.fn().mockResolvedValue('Smatal Tech'),
      getCompanyWebsite: jest.fn().mockResolvedValue(''),
      getCompanyAddress: jest.fn().mockResolvedValue('Chennai'),
      getCompanyPhone: jest.fn().mockResolvedValue(''),
      getCompanyEmail: jest.fn().mockResolvedValue('hr@smatal.com'),
      getCompanyAuthorizedPerson: jest.fn().mockResolvedValue('Ravi'),
      getCompanyAuthorizedPersonDesignation: jest.fn().mockResolvedValue('HR'),
      getEmployeeDesignation: jest.fn().mockResolvedValue(''),
      getEmployeeDepartment: jest.fn().mockResolvedValue('Engineering'),
      getEmployeeEmploymentType: jest.fn().mockResolvedValue('Full-time'),
      getEmployeeJoiningDate: jest.fn().mockResolvedValue(''),
      getEmployeeProbationEndDate: jest.fn().mockResolvedValue(''),
      getEmployeeConfirmationDate: jest.fn().mockResolvedValue(''),
      getEmployeeResignationDate: jest.fn().mockResolvedValue(''),
      getEmployeeLastWorkingDate: jest.fn().mockResolvedValue(''),
      getEmployeeSalary: jest.fn().mockResolvedValue(''),
      getEmployeeOfferSalary: jest.fn().mockResolvedValue(''),
      getEmployeePhone: jest.fn().mockResolvedValue(''),
      getEmployeeDateOfBirth: jest.fn().mockResolvedValue(''),
      getEmployeeGender: jest.fn().mockResolvedValue(''),
      getEmployeeAddress: jest.fn().mockResolvedValue(''),
      getCustomFieldValue: jest.fn().mockResolvedValue(''),
    } as any;

    const mailService = {
      sendMail: jest.fn().mockResolvedValue({
        messageId: '<msg-1@ethereal.email>',
        previewUrl: 'https://ethereal.email/message/abc',
        isTestEmail: true,
      }),
    } as any;

    const handler = new SendTemplateEmailHandler(
      templateRepo,
      automaticResolver,
      {} as any,
      {} as any,
      pdfConverter,
      {} as any,
      liveDataProvider,
      mailService,
    );

    const result = await handler.execute(
      new SendTemplateEmailCommand(
        'tmpl-1',
        'comp-1',
        'user-1',
        'Arun Kumar',
        'arun@example.com',
        'Software Engineer',
        '8,00,000 LPA',
        '01 May 2026',
        undefined,
        undefined,
        '31 Dec 2026',
      ),
    );

    expect(result.isSuccess).toBe(true);
    expect(pdfConverter.convertToPdf).toHaveBeenCalledTimes(1);
    const htmlArg = pdfConverter.convertToPdf.mock.calls[0][0].toString('utf-8');
    expect(htmlArg).toContain('Arun Kumar');
    expect(htmlArg).toContain('arun@example.com');
    expect(htmlArg).toContain('Smatal Tech');
    expect(htmlArg).toContain('Software Engineer');
    expect(htmlArg).toContain('8,00,000 LPA');
    expect(htmlArg).toContain('01 May 2026');
    expect(htmlArg).toContain('31 Dec 2026');

    expect(mailService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'arun@example.com',
        subject: 'Offer Letter - Smatal Tech',
        attachments: [
          expect.objectContaining({
            filename: 'Offer_Letter_Arun_Kumar.pdf',
            contentType: 'application/pdf',
          }),
        ],
      }),
    );

    const value = result.getValue();
    expect(value.previewUrl).toBe('https://ethereal.email/message/abc');
    expect(value.isTestEmail).toBe(true);
  });

  it('replaces square-bracket placeholders like [Candidate Name], [Job Title], [Date of Joining], [Amount], [Effective Date / Last Working Date]', async () => {
    const version = TemplateVersionEntity.create(
      {
        businessId: 'TVER-002',
        templateId: 'tmpl-2',
        versionNumber: 1,
        content:
          '<p>Dear [Candidate Name], Role: [Job Title] (e.g., IT Trainer), Salary: Rs. [Amount], Joining: [Date of Joining], LWD: [Effective Date / Last Working Date]</p>',
        contentType: 'html',
        status: TemplateVersionStatus.PUBLISHED,
        placeholders: [],
        isDeleted: false,
        version: 1,
        createdBy: 'user-1',
        updatedBy: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      new Identifier<string>('ver-2'),
    );

    const template = TemplateAggregate.create(
      {
        businessId: 'TMPL-002',
        companyId: 'comp-1',
        documentTypeId: 'dtype-1',
        name: 'Uploaded Offer Letter',
        status: TemplateStatus.PUBLISHED,
        versions: [version],
        isDeleted: false,
        version: 1,
        createdBy: 'user-1',
        updatedBy: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      new Identifier<string>('tmpl-2'),
    );

    const pdfConverter = {
      convertToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4-MOCK')),
    } as any;

    const mailService = {
      sendMail: jest.fn().mockResolvedValue({
        messageId: '<msg-2>',
        previewUrl: null,
        isTestEmail: false,
      }),
    } as any;

    const registryService = new PlaceholderRegistryService({
      fieldDefinition: { findMany: jest.fn().mockResolvedValue([]) },
    } as any);

    const handler = new SendTemplateEmailHandler(
      { findById: jest.fn().mockResolvedValue(template) } as any,
      new AutomaticResolverService(registryService),
      {} as any,
      {} as any,
      pdfConverter,
      {} as any,
      {
        getCompanyName: jest.fn().mockResolvedValue('Smatal Academy'),
        getCompanyWebsite: jest.fn().mockResolvedValue(''),
        getCompanyAddress: jest.fn().mockResolvedValue(''),
        getCompanyPhone: jest.fn().mockResolvedValue(''),
        getCompanyEmail: jest.fn().mockResolvedValue(''),
        getCompanyAuthorizedPerson: jest.fn().mockResolvedValue(''),
        getCompanyAuthorizedPersonDesignation: jest.fn().mockResolvedValue(''),
        getEmployeeDesignation: jest.fn().mockResolvedValue(''),
        getEmployeeDepartment: jest.fn().mockResolvedValue(''),
        getEmployeeEmploymentType: jest.fn().mockResolvedValue(''),
        getEmployeeJoiningDate: jest.fn().mockResolvedValue(''),
        getEmployeeProbationEndDate: jest.fn().mockResolvedValue(''),
        getEmployeeConfirmationDate: jest.fn().mockResolvedValue(''),
        getEmployeeResignationDate: jest.fn().mockResolvedValue(''),
        getEmployeeLastWorkingDate: jest.fn().mockResolvedValue(''),
        getEmployeeSalary: jest.fn().mockResolvedValue(''),
        getEmployeeOfferSalary: jest.fn().mockResolvedValue(''),
        getEmployeePhone: jest.fn().mockResolvedValue(''),
        getEmployeeDateOfBirth: jest.fn().mockResolvedValue(''),
        getEmployeeGender: jest.fn().mockResolvedValue(''),
        getEmployeeAddress: jest.fn().mockResolvedValue(''),
        getCustomFieldValue: jest.fn().mockResolvedValue(''),
      } as any,
      mailService,
    );

    const result = await handler.execute(
      new SendTemplateEmailCommand(
        'tmpl-2',
        'comp-1',
        'user-1',
        'Arun Kumar',
        'arun@example.com',
        'Full Stack Developer',
        '6,00,000',
        '15 Jan 2027',
        undefined,
        undefined,
        '30 Nov 2027',
      ),
    );

    expect(result.isSuccess).toBe(true);
    const htmlArg = pdfConverter.convertToPdf.mock.calls[0][0].toString('utf-8');
    expect(htmlArg).toContain('Arun Kumar');
    expect(htmlArg).toContain('Full Stack Developer');
    expect(htmlArg).not.toContain('(e.g., IT Trainer)');
    expect(htmlArg).toContain('6,00,000');
    expect(htmlArg).toContain('15 Jan 2027');
    expect(htmlArg).toContain('30 Nov 2027');
  });

  it('replaces human-friendly curly labels like {{Recipient Name}}, {{Recipient Email}}, {{Role / Designation}}, {{Salary / CTC}}, {{Joining Date}}', async () => {
    const version = TemplateVersionEntity.create(
      {
        businessId: 'TVER-003',
        templateId: 'tmpl-3',
        versionNumber: 1,
        content:
          '<p>To: {{Recipient Name}} ({{Recipient Email}}) | Role: {{Role / Designation}} | CTC: {{Salary / CTC}} | DOJ: {{Joining Date}}</p>',
        contentType: 'html',
        status: TemplateVersionStatus.PUBLISHED,
        placeholders: [],
        isDeleted: false,
        version: 1,
        createdBy: 'user-1',
        updatedBy: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      new Identifier<string>('ver-3'),
    );

    const template = TemplateAggregate.create(
      {
        businessId: 'TMPL-003',
        companyId: 'comp-1',
        documentTypeId: 'dtype-1',
        name: 'Custom Offer Template',
        status: TemplateStatus.PUBLISHED,
        versions: [version],
        isDeleted: false,
        version: 1,
        createdBy: 'user-1',
        updatedBy: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      new Identifier<string>('tmpl-3'),
    );

    const pdfConverter = {
      convertToPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4-MOCK')),
    } as any;

    const mailService = {
      sendMail: jest.fn().mockResolvedValue({
        messageId: '<msg-3>',
        previewUrl: null,
        isTestEmail: false,
      }),
    } as any;

    const registryService = new PlaceholderRegistryService({
      fieldDefinition: { findMany: jest.fn().mockResolvedValue([]) },
    } as any);

    const handler = new SendTemplateEmailHandler(
      { findById: jest.fn().mockResolvedValue(template) } as any,
      new AutomaticResolverService(registryService),
      {} as any,
      {} as any,
      pdfConverter,
      {} as any,
      {
        getCompanyName: jest.fn().mockResolvedValue('Smatal Academy'),
        getCompanyWebsite: jest.fn().mockResolvedValue(''),
        getCompanyAddress: jest.fn().mockResolvedValue(''),
        getCompanyPhone: jest.fn().mockResolvedValue(''),
        getCompanyEmail: jest.fn().mockResolvedValue(''),
        getCompanyAuthorizedPerson: jest.fn().mockResolvedValue(''),
        getCompanyAuthorizedPersonDesignation: jest.fn().mockResolvedValue(''),
        getEmployeeDesignation: jest.fn().mockResolvedValue(''),
        getEmployeeDepartment: jest.fn().mockResolvedValue(''),
        getEmployeeEmploymentType: jest.fn().mockResolvedValue(''),
        getEmployeeJoiningDate: jest.fn().mockResolvedValue(''),
        getEmployeeProbationEndDate: jest.fn().mockResolvedValue(''),
        getEmployeeConfirmationDate: jest.fn().mockResolvedValue(''),
        getEmployeeResignationDate: jest.fn().mockResolvedValue(''),
        getEmployeeLastWorkingDate: jest.fn().mockResolvedValue(''),
        getEmployeeSalary: jest.fn().mockResolvedValue(''),
        getEmployeeOfferSalary: jest.fn().mockResolvedValue(''),
        getEmployeePhone: jest.fn().mockResolvedValue(''),
        getEmployeeDateOfBirth: jest.fn().mockResolvedValue(''),
        getEmployeeGender: jest.fn().mockResolvedValue(''),
        getEmployeeAddress: jest.fn().mockResolvedValue(''),
        getCustomFieldValue: jest.fn().mockResolvedValue(''),
      } as any,
      mailService,
    );

    const result = await handler.execute(
      new SendTemplateEmailCommand(
        'tmpl-3',
        'comp-1',
        'user-1',
        'Arun Kumar',
        'arun@example.com',
        'Backend Developer',
        '7,50,000',
        '10 Feb 2027',
      ),
    );

    expect(result.isSuccess).toBe(true);
    const htmlArg = pdfConverter.convertToPdf.mock.calls[0][0].toString('utf-8');
    expect(htmlArg).toContain('Arun Kumar');
    expect(htmlArg).toContain('arun@example.com');
    expect(htmlArg).toContain('Backend Developer');
    expect(htmlArg).toContain('7,50,000');
    expect(htmlArg).toContain('10 Feb 2027');
  });
});
