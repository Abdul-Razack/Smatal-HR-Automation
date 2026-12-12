import { Readable } from 'stream';
import PizZip from 'pizzip';
import { IEntityDataProvider, EntityDataQuery } from '../../domain/ports/IEntityDataProvider';
import { AutomaticResolverService } from '../../domain/services/AutomaticResolverService';
import { TemplateAggregate } from '../../domain/aggregates/TemplateAggregate';
import { TemplateVersionEntity } from '../../domain/entities/TemplateVersionEntity';
import { DocxGeneratorStrategy } from '../generators/DocxGeneratorStrategy';
import { HtmlConverterService } from './HtmlConverterService';
import { PdfConverterService } from './PdfConverterService';
import { StorageFactory } from '../../../../../infrastructure/storage/StorageFactory';
import { DocumentRenderContext } from '../../domain/models/DocumentRenderContext';

export function scanHtmlPlaceholders(html: string): string[] {
  const regex = /\{\{([^}]+)\}\}/g;
  const keys = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    keys.add(m[1].trim());
  }
  return Array.from(keys);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function resolveFriendlyPlaceholderValues(
  dataProvider: IEntityDataProvider,
  contextIds: {
    companyId: string;
    profileId: string;
    candidateId?: string;
    employeeId?: string;
  },
): Promise<{
  normalizedMap: Record<string, string>;
  fields: {
    fullName: string;
    firstName: string;
    lastName: string;
    personalEmail: string;
    designation: string;
    department: string;
    effectiveSalary: string;
    joiningDate: string;
    lastWorkingDate: string;
    companyName: string;
    authorizedPerson: string;
    currentDate: string;
  };
}> {
  const [
    fullName,
    firstName,
    lastName,
    personalEmail,
    designation,
    department,
    salary,
    offerSalary,
    joiningDate,
    lastWorkingDate,
    companyName,
    authorizedPerson,
    companyEmail,
    companyPhone,
    companyAddress,
    companyWebsite,
    authorizedPersonDesignation,
  ] = await Promise.all([
    dataProvider.getEmployeeFullName(contextIds),
    dataProvider.getEmployeeFirstName(contextIds),
    dataProvider.getEmployeeLastName(contextIds),
    dataProvider.getEmployeePersonalEmail(contextIds),
    dataProvider.getEmployeeDesignation(contextIds),
    dataProvider.getEmployeeDepartment(contextIds),
    dataProvider.getEmployeeSalary(contextIds),
    dataProvider.getEmployeeOfferSalary(contextIds),
    dataProvider.getEmployeeJoiningDate(contextIds),
    dataProvider.getEmployeeLastWorkingDate(contextIds),
    dataProvider.getCompanyName(contextIds),
    dataProvider.getCompanyAuthorizedPerson(contextIds),
    dataProvider.getCompanyEmail(contextIds),
    dataProvider.getCompanyPhone(contextIds),
    dataProvider.getCompanyAddress(contextIds),
    dataProvider.getCompanyWebsite(contextIds),
    dataProvider.getCompanyAuthorizedPersonDesignation(contextIds),
  ]);

  const currentDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const effectiveSalary = offerSalary || salary;

  const aliases: Record<string, string> = {
    'recipient name': fullName,
    'candidate name': fullName,
    'employee full name': fullName,
    'employee name': fullName,
    'full name': fullName,
    name: fullName,
    'candidate.fullname': fullName,
    'employee.fullname': fullName,
    'first name': firstName,
    'candidate.firstname': firstName,
    'employee.firstname': firstName,
    'last name': lastName,
    'candidate.lastname': lastName,
    'employee.lastname': lastName,
    'recipient email': personalEmail,
    'personal email': personalEmail,
    'email address': personalEmail,
    email: personalEmail,
    'employee.personalemail': personalEmail,
    'role / designation': designation,
    'role/designation': designation,
    role: designation,
    designation,
    'job title': designation,
    position: designation,
    'position / designation': designation,
    'employee.designation': designation,
    department,
    'employee.department': department,
    'salary / ctc': effectiveSalary,
    'salary/ctc': effectiveSalary,
    salary: effectiveSalary,
    ctc: effectiveSalary,
    amount: effectiveSalary,
    'offer salary': effectiveSalary,
    'compensation': effectiveSalary,
    'compensation (ctc)': effectiveSalary,
    'employee.salary': effectiveSalary,
    'employee.offersalary': effectiveSalary,
    'joining date': joiningDate,
    'date of joining': joiningDate,
    'employee.joiningdate': joiningDate,
    'last working date': lastWorkingDate,
    'effective date / last working date': lastWorkingDate,
    'effective date': lastWorkingDate,
    'termination date': lastWorkingDate,
    'employee.lastworkingdate': lastWorkingDate,
    'current date': currentDate,
    date: currentDate,
    'system.currentdate': currentDate,
    'company name': companyName,
    'company.name': companyName,
    'company.email': companyEmail,
    'company.phone': companyPhone,
    'company.address': companyAddress,
    'company.website': companyWebsite,
    'authorized signatory': authorizedPerson,
    'authorized person': authorizedPerson,
    'company.authorizedperson': authorizedPerson,
    'company.authorizedpersondesignation': authorizedPersonDesignation,
  };

  return {
    normalizedMap: aliases,
    fields: {
      fullName,
      firstName,
      lastName,
      personalEmail,
      designation,
      department,
      effectiveSalary,
      joiningDate,
      lastWorkingDate,
      companyName,
      authorizedPerson,
      currentDate,
    },
  };
}

function scanDocxCurlyPlaceholders(docxBuffer: Buffer): string[] {
  try {
    const zip = new PizZip(docxBuffer);
    const keys = new Set<string>();
    for (const filename of Object.keys(zip.files)) {
      if (!/^word\/(document|header\d*|footer\d*)\.xml$/i.test(filename)) continue;
      const xml = zip.file(filename)?.asText();
      if (!xml) continue;
      const plain = xml.replace(/<[^>]+>/g, '');
      const matches = plain.match(/\{\{([^}]+)\}\}/g) || [];
      for (const m of matches) {
        keys.add(m.slice(2, -2).trim());
      }
    }
    return Array.from(keys);
  } catch {
    return [];
  }
}

async function replaceBracketPlaceholders(
  html: string,
  dataProvider: IEntityDataProvider,
  contextIds: {
    companyId: string;
    profileId: string;
    candidateId?: string;
    employeeId?: string;
  },
): Promise<string> {
  if (!html.includes('[')) return html;

  const { fields } = await resolveFriendlyPlaceholderValues(dataProvider, contextIds);
  const {
    fullName,
    firstName,
    lastName,
    personalEmail,
    designation,
    department,
    effectiveSalary,
    joiningDate,
    lastWorkingDate,
    companyName,
    authorizedPerson,
    currentDate,
  } = fields;

  const sp = '(?:\\s|&nbsp;|\\u00a0)+';
  const optSp = '(?:\\s|&nbsp;|\\u00a0)*';
  const bracketValues: Array<[RegExp, string]> = [
    [new RegExp(`\\[${optSp}(?:Candidate${sp}Name|Employee${sp}Full${sp}Name|Employee${sp}Name|Recipient${sp}Name|Full${sp}Name)${optSp}\\]`, 'gi'), fullName],
    [new RegExp(`\\[${optSp}First${sp}Name${optSp}\\]`, 'gi'), firstName],
    [new RegExp(`\\[${optSp}Last${sp}Name${optSp}\\]`, 'gi'), lastName],
    [new RegExp(`\\[${optSp}(?:Personal${sp}Email|Email${sp}Address|Email|Recipient${sp}Email)${optSp}\\]`, 'gi'), personalEmail],
    [new RegExp(`\\[${optSp}(?:Job${sp}Title|Designation|Position|Role(?:${sp}\\/${sp}Designation)?)${optSp}\\](?:${optSp}\\(e\\.g\\.[^)]*\\))?`, 'gi'), designation],
    [new RegExp(`\\[${optSp}Department(?:${optSp}\\/[^[\\]]*)?${optSp}\\]`, 'gi'), department],
    [new RegExp(`\\[${optSp}(?:Amount|Salary(?:${sp}\\/${sp}CTC)?|CTC|Offer${sp}Salary)${optSp}\\]`, 'gi'), effectiveSalary],
    [new RegExp(`\\[${optSp}(?:Date${sp}of${sp}Joining|Joining${sp}Date)${optSp}\\]`, 'gi'), joiningDate],
    [new RegExp(`\\[${optSp}(?:Effective${sp}Date${optSp}\\/${optSp}Last${sp}Working${sp}Date|Last${sp}Working${sp}Date|Effective${sp}Date|Termination${sp}Date)${optSp}\\]`, 'gi'), lastWorkingDate],
    [new RegExp(`\\[${optSp}(?:Current${sp}Date|Date)${optSp}\\]`, 'gi'), currentDate],
    [new RegExp(`\\[${optSp}Company${sp}Name${optSp}\\]`, 'gi'), companyName],
    [new RegExp(`\\[${optSp}Authorized${sp}Signatory${sp}Signature${sp}Line${optSp}\\]`, 'gi'), authorizedPerson],
  ];

  let out = html;
  for (const [pattern, rawVal] of bracketValues) {
    if (rawVal && rawVal.trim()) {
      out = out.replace(pattern, escapeHtml(rawVal.trim()));
    }
  }
  return out;
}

export function selectTemplateVersion(
  template: TemplateAggregate,
  preferredVersionId?: string,
): TemplateVersionEntity | undefined {
  const nonDeleted = template.versions.filter((v) => !v.isDeleted);
  if (preferredVersionId) {
    const matched = nonDeleted.find(
      (v) => v.id.toValue() === preferredVersionId,
    );
    if (matched) return matched;
  }
  const active = template.getActiveVersion();
  if (active && !active.isDeleted) return active;

  const sorted = [...nonDeleted].sort(
    (a, b) => b.versionNumber - a.versionNumber,
  );
  return sorted[0];
}

export interface TemplateRenderDeps {
  automaticResolver: AutomaticResolverService;
  docxGenerator: DocxGeneratorStrategy;
  htmlConverter: HtmlConverterService;
  pdfConverter: PdfConverterService;
  storageFactory: StorageFactory;
}

export interface RenderedTemplateOutput {
  html: string;
  pdfBuffer?: Buffer;
  resolvedKeys: string[];
  unresolvedKeys: string[];
  errors: string[];
  warnings: string[];
}

export async function renderTemplateVersion(params: {
  version: TemplateVersionEntity;
  companyId: string;
  dataProvider: IEntityDataProvider;
  format: 'HTML' | 'PDF';
  candidateId?: string;
  employeeId?: string;
  deps: TemplateRenderDeps;
}): Promise<RenderedTemplateOutput> {
  const { version, companyId, dataProvider, format, candidateId, employeeId, deps } = params;
  const contextIds = {
    companyId,
    profileId: employeeId || candidateId || '',
    candidateId,
    employeeId,
  };

  if (version.contentType === 'html') {
    const htmlString = version.content || '';
    const keys = scanHtmlPlaceholders(htmlString);
    const resolution = await deps.automaticResolver.resolvePlaceholders(
      keys,
      contextIds,
      dataProvider,
    );
    const { normalizedMap } = await resolveFriendlyPlaceholderValues(
      dataProvider,
      contextIds,
    );

    let resolved = htmlString;
    for (const [k, v] of Object.entries(resolution.resolvedValues)) {
      resolved = resolved.replaceAll(`{{${k}}}`, escapeHtml(v));
    }
    resolved = resolved.replace(/\{\{([^}]+)\}\}/g, (match, rawKey: string) => {
      const val = normalizedMap[rawKey.trim().toLowerCase()];
      return val !== undefined && val !== '' ? escapeHtml(val) : match;
    });
    resolved = await replaceBracketPlaceholders(resolved, dataProvider, contextIds);
    let pdfBuffer: Buffer | undefined;
    if (format === 'PDF') {
      pdfBuffer = await deps.pdfConverter.convertToPdf(
        Buffer.from(resolved, 'utf-8'),
        'html',
      );
    }
    return {
      html: resolved,
      pdfBuffer,
      resolvedKeys: resolution.resolvedKeys,
      unresolvedKeys: resolution.unresolvedKeys,
      errors: resolution.errors,
      warnings: resolution.warnings,
    };
  }

  if (version.contentType !== 'docx' || !version.storageUri) {
    throw new Error('No supported template version content found.');
  }

  const storage = deps.storageFactory.getService();
  const downloaded = await storage.download(version.storageUri);
  const templateBuffer = Buffer.isBuffer(downloaded)
    ? downloaded
    : Buffer.from(downloaded);

  const scannedDocxKeys = scanDocxCurlyPlaceholders(templateBuffer);
  const allDocxKeys = Array.from(
    new Set([
      ...version.placeholders.map((p) => p.placeholderKey),
      ...scannedDocxKeys,
    ]),
  );

  const resolution = await deps.automaticResolver.resolvePlaceholders(
    allDocxKeys,
    contextIds,
    dataProvider,
  );
  const { normalizedMap } = await resolveFriendlyPlaceholderValues(
    dataProvider,
    contextIds,
  );

  const mergedPlaceholders: Record<string, string> = {
    ...resolution.resolvedValues,
  };
  for (const key of allDocxKeys) {
    if (!mergedPlaceholders[key]) {
      const friendlyVal = normalizedMap[key.trim().toLowerCase()];
      if (friendlyVal !== undefined) {
        mergedPlaceholders[key] = friendlyVal;
      }
    }
  }

  const renderContext: DocumentRenderContext = {
    tenantId: companyId,
    companyId,
    profileId: contextIds.profileId,
    placeholders: mergedPlaceholders,
    locale: 'en-US',
    timezone: 'UTC',
    currency: 'USD',
    generatedDate: new Date(),
  };

  const docxResult = await deps.docxGenerator.generate(
    Readable.from([templateBuffer]),
    renderContext,
  );

  const chunks: Buffer[] = [];
  for await (const chunk of docxResult.stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const docxBuffer = Buffer.concat(chunks);

  const htmlResult = await deps.htmlConverter.convertDocxToHtml(docxBuffer);
  const finalHtml = await replaceBracketPlaceholders(
    htmlResult.html,
    dataProvider,
    contextIds,
  );
  let pdfBuffer: Buffer | undefined;
  if (format === 'PDF') {
    pdfBuffer = await deps.pdfConverter.convertToPdf(
      Buffer.from(finalHtml),
      'html',
    );
  }

  return {
    html: format === 'HTML' ? finalHtml : '',
    pdfBuffer,
    resolvedKeys: resolution.resolvedKeys,
    unresolvedKeys: resolution.unresolvedKeys,
    errors: resolution.errors,
    warnings: resolution.warnings,
  };
}

export interface RecipientPlaceholderOverrides {
  recipientName: string;
  recipientEmail: string;
  designation?: string;
  salary?: string;
  joiningDate?: string;
  lastWorkingDate?: string;
}

/**
 * Resolves company placeholders from live PostgreSQL records while filling
 * candidate/employee placeholders from explicit recipient input.
 */
export class RecipientOverrideDataProvider implements IEntityDataProvider {
  private readonly firstName: string;
  private readonly lastName: string;
  private readonly fullName: string;

  constructor(
    private readonly overrides: RecipientPlaceholderOverrides,
    private readonly liveProvider: IEntityDataProvider,
  ) {
    this.fullName = overrides.recipientName.trim();
    const parts = this.fullName.split(/\s+/).filter(Boolean);
    this.firstName = parts[0] || this.fullName;
    this.lastName = parts.slice(1).join(' ');
  }

  getCompanyName(q: EntityDataQuery) { return this.liveProvider.getCompanyName(q); }
  getCompanyWebsite(q: EntityDataQuery) { return this.liveProvider.getCompanyWebsite(q); }
  getCompanyAddress(q: EntityDataQuery) { return this.liveProvider.getCompanyAddress(q); }
  getCompanyPhone(q: EntityDataQuery) { return this.liveProvider.getCompanyPhone(q); }
  getCompanyEmail(q: EntityDataQuery) { return this.liveProvider.getCompanyEmail(q); }
  getCompanyAuthorizedPerson(q: EntityDataQuery) { return this.liveProvider.getCompanyAuthorizedPerson(q); }
  getCompanyAuthorizedPersonDesignation(q: EntityDataQuery) { return this.liveProvider.getCompanyAuthorizedPersonDesignation(q); }
  getCompanyLogo(q: EntityDataQuery) {
    return this.liveProvider.getCompanyLogo ? this.liveProvider.getCompanyLogo(q) : Promise.resolve('');
  }
  getCompanySignature(q: EntityDataQuery) {
    return this.liveProvider.getCompanySignature ? this.liveProvider.getCompanySignature(q) : Promise.resolve('');
  }

  async getEmployeeFirstName() { return this.firstName; }
  async getEmployeeLastName() { return this.lastName || '-'; }
  async getEmployeeFullName() { return this.fullName; }
  async getEmployeeId() { return 'OFFER-CANDIDATE'; }
  async getEmployeeNumber() { return 'OFFER-001'; }

  async getEmployeeDesignation(q: EntityDataQuery) {
    return this.overrides.designation?.trim() || this.liveProvider.getEmployeeDesignation(q);
  }
  async getEmployeeDepartment(q: EntityDataQuery) {
    return this.liveProvider.getEmployeeDepartment(q);
  }
  async getEmployeeEmploymentType(q: EntityDataQuery) {
    return this.liveProvider.getEmployeeEmploymentType(q);
  }
  async getEmployeeJoiningDate(q: EntityDataQuery) {
    return this.overrides.joiningDate?.trim() || this.liveProvider.getEmployeeJoiningDate(q);
  }
  getEmployeeProbationEndDate(q: EntityDataQuery) { return this.liveProvider.getEmployeeProbationEndDate(q); }
  getEmployeeConfirmationDate(q: EntityDataQuery) { return this.liveProvider.getEmployeeConfirmationDate(q); }
  getEmployeeResignationDate(q: EntityDataQuery) { return this.liveProvider.getEmployeeResignationDate(q); }
  async getEmployeeLastWorkingDate(q: EntityDataQuery) {
    return this.overrides.lastWorkingDate?.trim() || this.liveProvider.getEmployeeLastWorkingDate(q);
  }

  async getEmployeeSalary(q: EntityDataQuery) {
    return this.overrides.salary?.trim() || this.liveProvider.getEmployeeSalary(q);
  }
  async getEmployeeOfferSalary(q: EntityDataQuery) {
    return this.overrides.salary?.trim() || this.liveProvider.getEmployeeOfferSalary(q);
  }

  async getEmployeePersonalEmail() { return this.overrides.recipientEmail.trim(); }
  getEmployeePhone(q: EntityDataQuery) { return this.liveProvider.getEmployeePhone(q); }
  getEmployeeDateOfBirth(q: EntityDataQuery) { return this.liveProvider.getEmployeeDateOfBirth(q); }
  getEmployeeGender(q: EntityDataQuery) { return this.liveProvider.getEmployeeGender(q); }
  getEmployeeAddress(q: EntityDataQuery) { return this.liveProvider.getEmployeeAddress(q); }

  async getCandidateFirstName() { return this.firstName; }
  async getCandidateLastName() { return this.lastName || '-'; }

  getCustomFieldValue(machineKey: string, q: EntityDataQuery) {
    return this.liveProvider.getCustomFieldValue(machineKey, q);
  }
}
