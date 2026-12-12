import { Injectable, Logger } from '@nestjs/common';
import * as mammoth from 'mammoth';
import PizZip from 'pizzip';

export interface HtmlConversionResult {
  html: string;
  messages: any[];
}

interface DocxLayoutMetadata {
  marginsMm: { top: number; right: number; bottom: number; left: number } | null;
  tables: Array<{ borderless: boolean; borderColor?: string }>;
  imageExtentsPx: Array<{ width: number; height: number }>;
}

const TWIPS_PER_INCH = 1440;
const MM_PER_INCH = 25.4;
const EMU_PER_INCH = 914400;
const PX_PER_INCH = 96;

@Injectable()
export class HtmlConverterService {
  private readonly logger = new Logger(HtmlConverterService.name);

  private extractDocxLayoutMetadata(buffer: Buffer): DocxLayoutMetadata {
    const empty: DocxLayoutMetadata = {
      marginsMm: null,
      tables: [],
      imageExtentsPx: [],
    };
    try {
      const zip = new PizZip(buffer);
      const xml = zip.file('word/document.xml')?.asText();
      if (!xml) return empty;

      // 1. Page margins (<w:pgMar w:top="504" w:right="792" w:bottom="504" w:left="792" .../>)
      let marginsMm: DocxLayoutMetadata['marginsMm'] = null;
      const pgMarMatch = xml.match(/<w:pgMar\b([^>]*)\/>/);
      if (pgMarMatch) {
        const attrs = pgMarMatch[1];
        const readTwips = (name: string, fallbackMm: number) => {
          const m = attrs.match(new RegExp(`w:${name}="(\\d+)"`));
          if (!m) return fallbackMm;
          const mm = (Number(m[1]) / TWIPS_PER_INCH) * MM_PER_INCH;
          return Math.max(6, Math.round(mm * 10) / 10);
        };
        marginsMm = {
          top: readTwips('top', 10),
          right: readTwips('right', 14),
          bottom: readTwips('bottom', 10),
          left: readTwips('left', 14),
        };
      }

      // 2. Table border metadata in document order
      const tables: DocxLayoutMetadata['tables'] = [];
      const tblMatches = xml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g) || [];
      for (const tblXml of tblMatches) {
        const bordersMatch = tblXml.match(/<w:tblBorders>([\s\S]*?)<\/w:tblBorders>/);
        if (!bordersMatch) {
          tables.push({ borderless: false });
          continue;
        }
        const bXml = bordersMatch[1];
        const edgeTags = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
        const hasVisibleBorder = edgeTags.some((edge) => {
          const edgeMatch = bXml.match(new RegExp(`<w:${edge}\\b([^>]*)/>`));
          if (!edgeMatch) return false;
          const edgeAttrs = edgeMatch[1];
          const valMatch = edgeAttrs.match(/w:val="([^"]+)"/);
          const szMatch = edgeAttrs.match(/w:sz="(\d+)"/);
          const val = valMatch?.[1] || 'single';
          const sz = szMatch ? Number(szMatch[1]) : 4;
          return val !== 'none' && val !== 'nil' && sz > 0;
        });

        const colorMatch = bXml.match(/w:color="([0-9A-Fa-f]{6})"/);
        tables.push({
          borderless: !hasVisibleBorder,
          borderColor: colorMatch ? `#${colorMatch[1]}` : undefined,
        });
      }

      // 3. Inline/anchored image display sizes (<wp:extent cx="..." cy="..."/>)
      const imageExtentsPx: DocxLayoutMetadata['imageExtentsPx'] = [];
      const extentMatches = xml.match(/<wp:extent\b([^>]*)\/>/g) || [];
      for (const extTag of extentMatches) {
        const cxMatch = extTag.match(/\bcx="(\d+)"/);
        const cyMatch = extTag.match(/\bcy="(\d+)"/);
        if (cxMatch && cyMatch) {
          const width = Math.max(16, Math.round((Number(cxMatch[1]) / EMU_PER_INCH) * PX_PER_INCH));
          const height = Math.max(16, Math.round((Number(cyMatch[1]) / EMU_PER_INCH) * PX_PER_INCH));
          imageExtentsPx.push({ width, height });
        }
      }

      return { marginsMm, tables, imageExtentsPx };
    } catch (err: any) {
      this.logger.warn(`DOCX layout metadata extraction skipped: ${err.message}`);
      return empty;
    }
  }

  private applyLayoutMetadataToHtml(html: string, meta: DocxLayoutMetadata): string {
    let tableIndex = 0;
    let output = html.replace(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi, (full, attrs, inner) => {
      const tableMeta = meta.tables[tableIndex++];
      if (!tableMeta) return full;

      if (tableMeta.borderless) {
        const cleanedInner = inner.replace(
          /<(td|th)\b([^>]*)>/gi,
          (_cellMatch: string, tag: string, cellAttrs: string) =>
            `<${tag}${cellAttrs} style="border: none; padding: 2px 4px;">`,
        );
        return `<table${attrs} class="docx-table-borderless" style="border-collapse: collapse; border: none; width: 100%;">${cleanedInner}</table>`;
      }

      const borderColor = tableMeta.borderColor || '#b8c4d4';
      const styledInner = inner.replace(
        /<(td|th)\b([^>]*)>/gi,
        (_cellMatch: string, tag: string, cellAttrs: string) =>
          `<${tag}${cellAttrs} style="border: 1px solid ${borderColor}; padding: 4px 8px;">`,
      );
      return `<table${attrs} class="docx-table-bordered" style="border-collapse: collapse; width: 100%;">${styledInner}</table>`;
    });

    let imgIndex = 0;
    output = output.replace(/<img\b([^>]*?)\s*\/?>/gi, (full, attrs) => {
      const ext = meta.imageExtentsPx[imgIndex++];
      if (!ext) return full;
      return `<img${attrs} width="${ext.width}" height="${ext.height}" style="width: ${ext.width}px; height: ${ext.height}px; max-width: 100%; object-fit: contain;" />`;
    });

    const m = meta.marginsMm;
    const marginAttrs = m
      ? ` data-margin-top="${m.top}mm" data-margin-right="${m.right}mm" data-margin-bottom="${m.bottom}mm" data-margin-left="${m.left}mm"`
      : '';

    return `<div class="docx-document"${marginAttrs}>${output}</div>`;
  }

  /**
   * Ensures external hyperlink relationships in DOCX .rels files have a Target attribute
   * so mammoth does not crash calling .replace() on an undefined href.
   */
  private sanitizeDocxRelationships(buffer: Buffer): Buffer {
    try {
      const zip = new PizZip(buffer);
      let modified = false;

      for (const filename of Object.keys(zip.files)) {
        if (!/^word\/_rels\/.*\.rels$/i.test(filename)) continue;
        const file = zip.file(filename);
        if (!file) continue;

        const xml = file.asText();
        const sanitized = xml.replace(
          /<Relationship\b([^>]*?)\/?>/g,
          (match, attrs: string) => {
            if (!/Type\s*=\s*["'][^"']*\/hyperlink["']/i.test(attrs)) {
              return match;
            }
            if (/\bTarget\s*=\s*["'][^"']+["']/i.test(attrs)) {
              return match;
            }
            modified = true;
            if (/\bTarget\s*=\s*["']\s*["']/i.test(attrs)) {
              return match.replace(/\bTarget\s*=\s*["']\s*["']/i, 'Target="#"');
            }
            const selfClosing = match.endsWith('/>');
            return `<Relationship${attrs} Target="#"${selfClosing ? '/>' : '>'}`;
          },
        );

        if (sanitized !== xml) {
          zip.file(filename, sanitized);
        }
      }

      if (!modified) return buffer;
      return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
    } catch (err: any) {
      this.logger.warn(`DOCX relationship sanitization skipped: ${err.message}`);
      return buffer;
    }
  }

  /**
   * Converts a DOCX buffer to an HTML string using Mammoth.
   */
  public async convertDocxToHtml(buffer: Buffer): Promise<HtmlConversionResult> {
    try {
      const safeBuffer = this.sanitizeDocxRelationships(buffer);

      // Mammoth supports extracting raw HTML from the DOCX structure
      const result = await mammoth.convertToHtml(
        { buffer: safeBuffer },
        {
          convertImage: mammoth.images.imgElement((image) => {
            return image.read('base64').then((imageBuffer) => {
              return {
                src: `data:${image.contentType || 'image/png'};base64,${imageBuffer}`,
              };
            });
          }),
        },
      );

      if (result.messages && result.messages.length > 0) {
        this.logger.warn(`Mammoth conversion warnings: ${JSON.stringify(result.messages)}`);
      }

      const layoutMeta = this.extractDocxLayoutMetadata(safeBuffer);
      const styledHtml = this.applyLayoutMetadataToHtml(result.value, layoutMeta);

      return {
        html: styledHtml,
        messages: result.messages || [],
      };
    } catch (error: any) {
      this.logger.error(`DOCX to HTML conversion failed: ${error.message}`);
      throw new Error('Failed to convert DOCX to HTML for preview.');
    }
  }
}
