import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { logInfo, logError, logWarn } from '../utils/logger';
import { cleanText, getAllFiles, generateId } from '../utils/helpers';

export interface ParsedDocument {
  id: string;
  title: string;
  url: string;
  filePath: string;
  content: string;
  sections: Section[];
  metadata: DocumentMetadata;
}

export interface Section {
  id: string;
  title: string;
  content: string;
  level: number;
  order: number;
}

export interface DocumentMetadata {
  wordCount: number;
  sectionCount: number;
  hasCodeBlocks: boolean;
  hasTables: boolean;
  links: string[];
  images: string[];
}

/**
 * HTML Parser for IEAM documentation
 */
export class HtmlParser {
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  /**
   * Parse all HTML files in directory
   */
  async parseAll(): Promise<ParsedDocument[]> {
    logInfo('Starting HTML parsing', { baseDir: this.baseDir });

    const htmlFiles = getAllFiles(this.baseDir, '.html');
    logInfo(`Found ${htmlFiles.length} HTML files`);

    const documents: ParsedDocument[] = [];

    for (const filePath of htmlFiles) {
      try {
        const doc = await this.parseFile(filePath);
        if (doc) {
          documents.push(doc);
        }
      } catch (error) {
        logError(`Failed to parse ${filePath}`, error as Error);
      }
    }

    logInfo(`Successfully parsed ${documents.length} documents`);
    return documents;
  }

  /**
   * Parse single HTML file
   */
  async parseFile(filePath: string): Promise<ParsedDocument | null> {
    try {
      const html = fs.readFileSync(filePath, 'utf-8');
      const $ = cheerio.load(html);

      // Extract title
      const title = this.extractTitle($);
      if (!title) {
        logWarn(`No title found in ${filePath}`);
        return null;
      }

      // Generate URL from file path
      const url = this.generateUrl(filePath);

      // Extract main content
      const content = this.extractContent($);
      if (!content || content.length < 50) {
        logWarn(`Insufficient content in ${filePath}`);
        return null;
      }

      // Extract sections
      const sections = this.extractSections($);

      // Extract metadata
      const metadata = this.extractMetadata($, content);

      const document: ParsedDocument = {
        id: generateId(),
        title,
        url,
        filePath,
        content,
        sections,
        metadata,
      };

      logInfo(`Parsed: ${title}`, { sections: sections.length });
      return document;
    } catch (error) {
      logError(`Error parsing ${filePath}`, error as Error);
      return null;
    }
  }

  /**
   * Extract title from HTML
   */
  private extractTitle($: cheerio.Root): string {
    // Try multiple selectors for title
    let title = $('h1').first().text().trim();
    if (!title) title = $('title').text().trim();
    if (!title) title = $('.page-title').text().trim();
    if (!title) title = $('article h1').first().text().trim();

    return cleanText(title);
  }

  /**
   * Extract main content from HTML
   */
  private extractContent($: cheerio.Root): string {
    // Remove unwanted elements
    $('script, style, nav, header, footer, .sidebar, .navigation').remove();

    // Try to find main content area
    let content = '';
    const selectors = [
      'main',
      'article',
      '.content',
      '.main-content',
      '#content',
      'body',
    ];

    for (const selector of selectors) {
      const element = $(selector);
      if (element.length > 0) {
        content = element.text();
        break;
      }
    }

    return cleanText(content);
  }

  /**
   * Extract sections from HTML
   */
  private extractSections($: cheerio.Root): Section[] {
    const sections: Section[] = [];
    let order = 0;

    // Find all headings (h1-h6)
    $('h1, h2, h3, h4, h5, h6').each((_, element) => {
      const $heading = $(element);
      // element may be a text node or other non-tag; use the cheerio 'name' property via any to be safe
      const rawName = (element as any).name || '';
      const tagName = String(rawName).toLowerCase();
      const level = parseInt(tagName.substring(1)) || 1;
      const title = cleanText($heading.text());

      if (!title) return;

      // Get content until next heading
      let content = '';
      let $next = $heading.next();

      while ($next.length > 0 && !$next.is('h1, h2, h3, h4, h5, h6')) {
        content += ' ' + $next.text();
        $next = $next.next();
      }

      sections.push({
        id: generateId(),
        title,
        content: cleanText(content),
        level,
        order: order++,
      });
    });

    return sections;
  }

  /**
   * Extract metadata from HTML
   */
  private extractMetadata(
    $: cheerio.Root,
    content: string
  ): DocumentMetadata {
    const wordCount = content.split(/\s+/).length;
    const hasCodeBlocks = $('pre, code').length > 0;
    const hasTables = $('table').length > 0;

    const links: string[] = [];
    $('a[href]').each((_, element) => {
      const href = $(element).attr('href');
      if (href && !href.startsWith('#')) {
        links.push(href);
      }
    });

    const images: string[] = [];
    $('img[src]').each((_, element) => {
      const src = $(element).attr('src');
      if (src) {
        images.push(src);
      }
    });

    return {
      wordCount,
      sectionCount: 0, // Will be set later
      hasCodeBlocks,
      hasTables,
      links: [...new Set(links)], // Remove duplicates
      images: [...new Set(images)],
    };
  }

  /**
   * Generate URL from file path
   */
  private generateUrl(filePath: string): string {
    const relativePath = path.relative(this.baseDir, filePath);
    return relativePath.replace(/\\/g, '/');
  }
}

/**
 * Extract entities from text (simple keyword extraction)
 */
export function extractEntities(text: string): string[] {
  const entities: Set<string> = new Set();

  // Common IEAM terms to look for
  const patterns = [
    /edge\s+node/gi,
    /management\s+hub/gi,
    /agent/gi,
    /service/gi,
    /policy/gi,
    /deployment/gi,
    /pattern/gi,
    /exchange/gi,
    /agreement/gi,
    /workload/gi,
    /cluster/gi,
    /device/gi,
  ];

  for (const pattern of patterns) {
    const matches = text.match(pattern);
    if (matches) {
      matches.forEach(match => entities.add(match.toLowerCase()));
    }
  }

  return Array.from(entities);
}

// Made with Bob
