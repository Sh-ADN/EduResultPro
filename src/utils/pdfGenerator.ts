import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

export const BUNDLED_BENGALI_FONT_FAMILY = 'Noto Sans Bengali';
export const PRINT_FONT_FAMILY = `'${BUNDLED_BENGALI_FONT_FAMILY}', sans-serif`;
const BENGALI_FONT_SAMPLE = 'বাংলা ফলাফল বিবরণী ০১২৩৪৫৬৭৮৯';
const DEFAULT_PDF_RENDER_SCALE = 2.5;
const MAX_CANVAS_AREA_PX = 16_000_000;

export interface ExportDocumentMeta {
  examType: string;
  className: string;
  sectionName: string;
  examYear?: string;
}

export function getExportFileBaseName(meta: ExportDocumentMeta): string {
  const safeExam = (meta.examType || 'ফলাফল').trim().replace(/\s+/g, '_');
  const safeClass = (meta.className || '').trim().replace(/\s+/g, '_');
  const safeSection = (meta.sectionName || '').trim().replace(/\s+/g, '');
  const classLabel = safeClass ? `${safeClass}_শ্রেণি` : '';
  const parts = [safeExam, classLabel, safeSection, 'ফলাফল_বিবরণী'].filter(
    Boolean
  );
  return parts.join('_');
}

/**
 * Prepares an offscreen, standardized A4-proportioned DOM clone of #printable-area
 * so that PDF output looks identical whether generated from a small mobile phone or desktop,
 * and completely unaffected by dark mode.
 */
function buildA4CloneContainer(sourceElement: HTMLElement): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-99999px';
  wrapper.style.top = '0';
  wrapper.style.width = '740px';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.color = '#000000';
  wrapper.style.padding = '8px 12px 16px 12px';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.zIndex = '-1';
  wrapper.style.fontFamily = PRINT_FONT_FAMILY;

  const clone = sourceElement.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.className = 'bg-white text-black relative';
  clone.style.fontFamily = PRINT_FONT_FAMILY;
  clone.style.width = '100%';
  clone.style.maxWidth = 'none';
  clone.style.margin = '0';
  clone.style.padding = '0';
  clone.style.border = 'none';
  clone.style.boxShadow = 'none';
  clone.style.backgroundColor = '#ffffff';
  clone.style.color = '#000000';

  // Remove hidden input auto-sizer spans
  clone.querySelectorAll('[data-input-sizer="true"]').forEach((el) => el.remove());

  // Replace live inputs with static, crisp text elements for PDF rendering
  const liveInputs = sourceElement.querySelectorAll('input');
  const cloneInputs = clone.querySelectorAll('input');

  cloneInputs.forEach((cloneInput, idx) => {
    const liveValue = liveInputs[idx]?.value?.trim() || '';
    const span = document.createElement('span');

    if (cloneInput.getAttribute('data-table-student-input') === 'true') {
      span.textContent = liveValue;
      span.style.display = 'inline-block';
      span.style.width = '100%';
      span.style.textAlign = 'center';
      span.style.color = '#000000';
      span.style.fontWeight = '500';
      span.style.padding = '2px 4px';
    } else {
      // Teacher signature line
      span.textContent = liveValue;
      span.style.display = 'inline-block';
      span.style.minWidth = '250px';
      span.style.borderBottom = '1px dotted #000000';
      span.style.padding = '0 6px 2px 6px';
      span.style.color = '#000000';
      span.style.minHeight = '22px';
      span.style.verticalAlign = 'bottom';
    }

    cloneInput.parentNode?.replaceChild(span, cloneInput);
  });

  // Ensure table borders and cells are crisp black on white
  clone.querySelectorAll('table').forEach((table) => {
    const t = table as HTMLTableElement;
    t.style.width = '100%';
    t.style.borderCollapse = 'collapse';
    t.style.border = '1px solid #000000';
  });

  clone.querySelectorAll('th, td').forEach((cell) => {
    const c = cell as HTMLElement;
    c.style.border = '1px solid #000000';
    c.style.color = '#000000';
  });

  wrapper.appendChild(clone);
  return wrapper;
}

/**
 * Finds a clean horizontal whitespace row near targetY in the canvas so that
 * multi-page A4 documents never slice a Bengali character or table line in half.
 */
function findSafePageBreakY(
  ctx: CanvasRenderingContext2D,
  width: number,
  startY: number,
  maxPageHeightPx: number,
  totalHeight: number
): number {
  const idealEnd = startY + maxPageHeightPx;
  if (idealEnd >= totalHeight) {
    return totalHeight;
  }

  const searchWindow = Math.min(120, Math.floor(maxPageHeightPx * 0.15));
  const minSearchY = Math.max(startY + 100, idealEnd - searchWindow);
  const scanHeight = idealEnd - minSearchY;

  if (scanHeight <= 0) {
    return idealEnd;
  }

  const imageData = ctx.getImageData(0, minSearchY, width, scanHeight).data;

  // Scan bottom-up from idealEnd to find a row that is completely white
  for (let rowOffset = scanHeight - 1; rowOffset >= 0; rowOffset--) {
    let isRowWhite = true;
    const rowStartIdx = rowOffset * width * 4;
    // Sample every 2nd pixel across the row for speed
    for (let x = 0; x < width; x += 2) {
      const idx = rowStartIdx + x * 4;
      const r = imageData[idx];
      const g = imageData[idx + 1];
      const b = imageData[idx + 2];
      if (r < 250 || g < 250 || b < 250) {
        isRowWhite = false;
        break;
      }
    }
    if (isRowWhite) {
      return minSearchY + rowOffset;
    }
  }

  return idealEnd;
}

async function ensureBundledBengaliFontLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts) {
    throw new Error(
      'বাংলা ফন্ট লোড করা সম্ভব হয়নি (Font Loading API অনুপস্থিত), তাই PDF এক্সপোর্ট বাতিল করা হয়েছে।'
    );
  }

  try {
    const [regularFaces, boldFaces] = await Promise.all([
      document.fonts.load(`400 16px "${BUNDLED_BENGALI_FONT_FAMILY}"`, BENGALI_FONT_SAMPLE),
      document.fonts.load(`700 16px "${BUNDLED_BENGALI_FONT_FAMILY}"`, BENGALI_FONT_SAMPLE),
    ]);
    await document.fonts.ready;

    const hasRegular = regularFaces.some((face) => face.status === 'loaded');
    const hasBold = boldFaces.some((face) => face.status === 'loaded');

    if (!hasRegular || !hasBold) {
      throw new Error(`"${BUNDLED_BENGALI_FONT_FAMILY}" ফন্ট ফাইল পাওয়া যায়নি।`);
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : '';
    throw new Error(
      `বাংলা ফন্ট লোড করতে না পারায় PDF তৈরি বাতিল করা হয়েছে।${reason ? ` (${reason})` : ''}`
    );
  }
}

function getSafeRenderScale(container: HTMLElement): number {
  const baseWidth = Math.max(1, container.scrollWidth || container.offsetWidth || 740);
  const baseHeight = Math.max(1, container.scrollHeight || container.offsetHeight || 1);
  const baseArea = baseWidth * baseHeight;

  let scale = DEFAULT_PDF_RENDER_SCALE;
  if (baseArea * scale * scale > MAX_CANVAS_AREA_PX) {
    scale = Math.floor(Math.sqrt(MAX_CANVAS_AREA_PX / baseArea) * 100) / 100;
    if (scale <= 0) {
      scale = 0.25;
    }
    while (
      scale > 0.1 &&
      Math.ceil(baseWidth * scale) * Math.ceil(baseHeight * scale) > MAX_CANVAS_AREA_PX
    ) {
      scale = Number(Math.max(0.1, scale - 0.05).toFixed(2));
    }
  }

  return scale;
}

/**
 * Generates a genuine A4 (210mm x 297mm) PDF Blob directly in the browser
 * without invoking window.print().
 */
export async function generateA4PdfBlob(sourceElement: HTMLElement): Promise<Blob> {
  const offscreenContainer = buildA4CloneContainer(sourceElement);
  document.body.appendChild(offscreenContainer);

  try {
    await ensureBundledBengaliFontLoaded();

    const scale = getSafeRenderScale(offscreenContainer);
    const canvas = await html2canvas(offscreenContainer, {
      scale,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 900,
    });

    // A4 dimensions in mm: 210 x 297
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidthMm = 210;
    const pageHeightMm = 297;
    const marginXMm = 13;
    const marginTopMm = 13;
    const marginBottomMm = 13;

    const usableWidthMm = pageWidthMm - marginXMm * 2; // 184mm
    const usableHeightMm = pageHeightMm - marginTopMm - marginBottomMm; // 271mm

    const canvasWidth = canvas.width;
    const canvasHeight = canvas.height;

    // Calculate how many canvas pixels fit into one A4 page's usable height
    const pxPerMm = canvasWidth / usableWidthMm;
    const maxPageHeightPx = Math.floor(usableHeightMm * pxPerMm);

    const ctx = canvas.getContext('2d');

    let currentY = 0;
    let pageIndex = 0;

    while (currentY < canvasHeight - 4) {
      const nextBreakY = ctx
        ? findSafePageBreakY(ctx, canvasWidth, currentY, maxPageHeightPx, canvasHeight)
        : Math.min(currentY + maxPageHeightPx, canvasHeight);

      const sliceHeightPx = nextBreakY - currentY;
      if (sliceHeightPx <= 0) break;

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvasWidth;
      pageCanvas.height = sliceHeightPx;

      const pageCtx = pageCanvas.getContext('2d');
      if (pageCtx) {
        pageCtx.fillStyle = '#ffffff';
        pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pageCtx.drawImage(
          canvas,
          0,
          currentY,
          canvasWidth,
          sliceHeightPx,
          0,
          0,
          canvasWidth,
          sliceHeightPx
        );
      }

      const sliceHeightMm = sliceHeightPx / pxPerMm;
      const imgData = pageCanvas.toDataURL('image/jpeg', 0.96);

      if (pageIndex > 0) {
        pdf.addPage('a4', 'portrait');
      }

      pdf.addImage(
        imgData,
        'JPEG',
        marginXMm,
        marginTopMm,
        usableWidthMm,
        sliceHeightMm,
        undefined,
        'FAST'
      );

      currentY = nextBreakY;
      pageIndex++;
    }

    return pdf.output('blob');
  } finally {
    if (offscreenContainer.parentNode) {
      offscreenContainer.parentNode.removeChild(offscreenContainer);
    }
  }
}

export const DOC_FONT_FAMILY = `'Nirmala UI', 'Noto Sans Bengali', sans-serif`;

export interface DocTopMeritRow {
  newRollDisplay: string;
  oldRollDisplay: string;
  name: string;
  gpaDisplay?: string;
  marksDisplay: string;
}

export interface DocCategoryBlock {
  title: string;
  text: string;
}

export interface DocExportData {
  headerLines: string[];
  isClass10: boolean;
  isGpaClass: boolean;
  hasMeritSection: boolean;
  topMeritRows: DocTopMeritRow[];
  restMeritText: string | null;
  categoryBlocks: DocCategoryBlock[];
  teacher1: string;
  teacher2: string;
}

function extractDocDataFromDom(sourceElement: HTMLElement): DocExportData {
  const children = Array.from(sourceElement.children) as HTMLElement[];
  const headerDiv = children[0];
  const headerParagraphs = headerDiv
    ? (Array.from(headerDiv.querySelectorAll('.text-center p')) as HTMLElement[]).map(
        (p) => (p.textContent || '').trim()
      )
    : [];

  const liveInputs = Array.from(sourceElement.querySelectorAll('input'));
  const tableInputs = liveInputs.filter(
    (inp) => inp.getAttribute('data-table-student-input') === 'true'
  );
  const teacherInputs = liveInputs.filter(
    (inp) => inp.getAttribute('data-table-student-input') !== 'true'
  );

  const table = sourceElement.querySelector('table');
  const thTexts = table
    ? Array.from(table.querySelectorAll('thead th')).map((th) => (th.textContent || '').trim())
    : [];
  const isClass10 = thTexts.some((t) => t === 'পূর্ব রোল');
  const isGpaClass = thTexts.some((t) => t.includes('জিপিএ'));

  const topMeritRows: DocTopMeritRow[] = [];
  if (table) {
    const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
    bodyRows.forEach((tr, idx) => {
      const cells = Array.from(tr.querySelectorAll('td'));
      const newRollDisplay = (cells[0]?.textContent || '').trim();
      const oldRollDisplay = (cells[1]?.textContent || '').trim();
      const name = (tableInputs[idx]?.value || '').trim();
      if (isGpaClass) {
        topMeritRows.push({
          newRollDisplay,
          oldRollDisplay,
          name,
          gpaDisplay: (cells[3]?.textContent || '').trim(),
          marksDisplay: (cells[4]?.textContent || '').trim(),
        });
      } else {
        topMeritRows.push({
          newRollDisplay,
          oldRollDisplay,
          name,
          marksDisplay: (cells[3]?.textContent || '').trim(),
        });
      }
    });
  }

  let hasMeritSection = false;
  let restMeritText: string | null = null;
  const categoryBlocks: DocCategoryBlock[] = [];

  for (let i = 1; i < children.length - 1; i++) {
    const block = children[i];
    const paragraphs = Array.from(block.querySelectorAll('p'));
    if (paragraphs.length === 0) continue;
    const firstTitle = (paragraphs[0].textContent || '').trim();
    if (firstTitle === 'মেধাতালিকা:') {
      hasMeritSection = true;
      if (paragraphs.length > 1) {
        restMeritText = (paragraphs[paragraphs.length - 1].textContent || '').trim();
      }
    } else if (paragraphs.length >= 2) {
      categoryBlocks.push({
        title: firstTitle,
        text: (paragraphs[1].textContent || '').trim(),
      });
    }
  }

  return {
    headerLines: headerParagraphs,
    isClass10,
    isGpaClass,
    hasMeritSection,
    topMeritRows,
    restMeritText,
    categoryBlocks,
    teacher1: (teacherInputs[0]?.value || '').trim(),
    teacher2: (teacherInputs[1]?.value || '').trim(),
  };
}

/**
 * Rebuilt MS Word / WPS (.doc) generator:
 * Pure HTML using ONLY tables and inline styles (no flex, grid, or Tailwind classes).
 * All dynamic/user-typed text is written via textContent / createTextNode.
 */
export function generateDocBlob(
  sourceElement: HTMLElement,
  structuredData?: DocExportData
): Blob {
  const data = structuredData ?? extractDocDataFromDom(sourceElement);

  const root = document.createElement('div');

  const createStyledEl = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    style: string,
    text?: string
  ): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    if (style) {
      el.setAttribute('style', style);
    }
    if (text !== undefined) {
      el.textContent = text;
    }
    return el;
  };

  // 1. Header layout table (Date boxes on right + centered exam headings)
  const headerTable = createStyledEl(
    'table',
    `width: 100%; border-collapse: collapse; border: none; margin-bottom: 24px; font-family: ${DOC_FONT_FAMILY};`
  );
  const headerTbody = document.createElement('tbody');

  const dateTr = document.createElement('tr');
  const dateTd = createStyledEl(
    'td',
    `border: none; padding: 0 0 6px 0; text-align: right; font-family: ${DOC_FONT_FAMILY};`
  );
  const dateInnerTable = createStyledEl(
    'table',
    `border-collapse: collapse; border: none; margin-left: auto; font-family: ${DOC_FONT_FAMILY};`
  );
  dateInnerTable.setAttribute('align', 'right');
  const dateInnerRow = document.createElement('tr');
  dateInnerRow.appendChild(
    createStyledEl(
      'td',
      `border: none; padding: 2px 6px 2px 0; font-size: 13px; font-weight: 500; vertical-align: middle; font-family: ${DOC_FONT_FAMILY};`,
      'তারিখ :'
    )
  );
  ['28px', '28px', '44px'].forEach((w) => {
    const boxTd = createStyledEl(
      'td',
      `border: 1px solid #000000; width: ${w}; height: 20px; padding: 0; font-size: 12px;`,
      '\u00A0'
    );
    dateInnerRow.appendChild(boxTd);
    if (w !== '44px') {
      dateInnerRow.appendChild(
        createStyledEl('td', 'border: none; width: 4px; padding: 0;', '')
      );
    }
  });
  const dateInnerTbody = document.createElement('tbody');
  dateInnerTbody.appendChild(dateInnerRow);
  dateInnerTable.appendChild(dateInnerTbody);
  dateTd.appendChild(dateInnerTable);
  dateTr.appendChild(dateTd);
  headerTbody.appendChild(dateTr);

  const titleTr = document.createElement('tr');
  const titleTd = createStyledEl(
    'td',
    `border: none; padding: 4px 0 0 0; text-align: center; font-family: ${DOC_FONT_FAMILY};`
  );
  data.headerLines.forEach((line) => {
    const p = createStyledEl(
      'p',
      `margin: 2px 0; text-align: center; font-weight: bold; font-size: 16px; line-height: 1.4; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
      line
    );
    titleTd.appendChild(p);
  });
  titleTr.appendChild(titleTd);
  headerTbody.appendChild(titleTr);
  headerTable.appendChild(headerTbody);
  root.appendChild(headerTable);

  // 2. Merit Section (মেধাতালিকা:)
  if (data.hasMeritSection) {
    root.appendChild(
      createStyledEl(
        'p',
        `margin: 0 0 10px 0; font-weight: bold; font-size: 15px; text-decoration: underline; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
        'মেধাতালিকা:'
      )
    );

    if (data.topMeritRows.length > 0) {
      const meritTable = createStyledEl(
        'table',
        `width: 100%; border-collapse: collapse; border: 1px solid #000000; margin-bottom: 16px; font-family: ${DOC_FONT_FAMILY};`
      );

      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      const headers = data.isGpaClass
        ? [
            { text: 'বর্তমান রোল', width: '14%' },
            { text: data.isClass10 ? 'পূর্ব রোল' : 'পূর্ব রোল ও শাখা', width: '18%' },
            { text: 'নাম', width: '38%' },
            { text: 'জিপিএ (গ্রেড)', width: '16%' },
            { text: 'প্রাপ্ত নম্বর', width: '14%' },
          ]
        : [
            { text: 'বর্তমান রোল', width: '15%' },
            { text: data.isClass10 ? 'পূর্ব রোল' : 'পূর্ব রোল ও শাখা', width: '20%' },
            { text: 'নাম', width: '48%' },
            { text: 'প্রাপ্ত নম্বর', width: '17%' },
          ];

      headers.forEach((h) => {
        headRow.appendChild(
          createStyledEl(
            'th',
            `border: 1px solid #000000; padding: 7px 6px; text-align: center; font-weight: bold; font-size: 13.5px; width: ${h.width}; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
            h.text
          )
        );
      });
      thead.appendChild(headRow);
      meritTable.appendChild(thead);

      const tbody = document.createElement('tbody');
      data.topMeritRows.forEach((row) => {
        const tr = document.createElement('tr');
        const cellStyle = `border: 1px solid #000000; padding: 6px; text-align: center; font-size: 13.5px; color: #000000; font-family: ${DOC_FONT_FAMILY};`;

        tr.appendChild(createStyledEl('td', `${cellStyle} font-weight: 600;`, row.newRollDisplay));
        tr.appendChild(createStyledEl('td', cellStyle, row.oldRollDisplay));
        tr.appendChild(createStyledEl('td', cellStyle, row.name || '\u00A0'));
        if (data.isGpaClass) {
          tr.appendChild(createStyledEl('td', cellStyle, row.gpaDisplay || '-'));
        }
        tr.appendChild(createStyledEl('td', cellStyle, row.marksDisplay));
        tbody.appendChild(tr);
      });
      meritTable.appendChild(tbody);
      root.appendChild(meritTable);
    }

    if (data.restMeritText) {
      root.appendChild(
        createStyledEl(
          'p',
          `margin: 0 0 18px 0; font-size: 14px; line-height: 1.8; text-align: justify; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
          data.restMeritText
        )
      );
    }
  }

  // 3. Other Categories (১ম বিবেচনা, ২য় বিবেচনা, বিশেষ বিবেচনা, অনুত্তীর্ণ)
  data.categoryBlocks.forEach((block) => {
    root.appendChild(
      createStyledEl(
        'p',
        `margin: 0 0 6px 0; font-weight: bold; font-size: 15px; text-decoration: underline; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
        block.title
      )
    );
    root.appendChild(
      createStyledEl(
        'p',
        `margin: 0 0 16px 0; font-size: 14px; line-height: 1.8; text-align: justify; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
        block.text
      )
    );
  });

  // 4. Signatures Table (no flex/grid)
  const sigTable = createStyledEl(
    'table',
    `width: 100%; border-collapse: collapse; border: none; margin-top: 36px; font-family: ${DOC_FONT_FAMILY};`
  );
  const sigTbody = document.createElement('tbody');

  const sigTitleRow = document.createElement('tr');
  sigTitleRow.appendChild(
    createStyledEl(
      'td',
      `border: none; padding: 0 0 16px 0; font-weight: bold; font-size: 14px; text-decoration: underline; color: #000000; font-family: ${DOC_FONT_FAMILY};`,
      'শ্রেণি শিক্ষক:'
    )
  );
  sigTbody.appendChild(sigTitleRow);

  [
    { prefix: '১। জনাব ', name: data.teacher1 },
    { prefix: '২। জনাব ', name: data.teacher2 },
  ].forEach((entry) => {
    const tr = document.createElement('tr');
    const td = createStyledEl(
      'td',
      `border: none; padding: 8px 0 10px 16px; font-size: 14px; color: #000000; font-family: ${DOC_FONT_FAMILY};`
    );
    td.appendChild(document.createTextNode(entry.prefix));
    const lineSpan = createStyledEl(
      'span',
      `border-bottom: 1px dotted #000000; text-decoration: underline; font-family: ${DOC_FONT_FAMILY};`
    );
    const padSpaces = '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0';
    lineSpan.appendChild(
      document.createTextNode(entry.name ? `${entry.name}${padSpaces}` : `${padSpaces}${padSpaces}`)
    );
    td.appendChild(lineSpan);
    tr.appendChild(td);
    sigTbody.appendChild(tr);
  });

  sigTable.appendChild(sigTbody);
  root.appendChild(sigTable);

  const header = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
  <meta charset='utf-8'>
  <title>ফলাফল বিবরণী</title>
  <style>
    @page { size: A4 portrait; margin: 13mm; }
    body { font-family: ${DOC_FONT_FAMILY}; color: #000000; background-color: #ffffff; margin: 0; padding: 0; }
  </style>
</head>
<body style="font-family: ${DOC_FONT_FAMILY}; color: #000000; background-color: #ffffff;">`;
  const footer = '</body></html>';

  const sourceHTML = header + root.innerHTML + footer;
  return new Blob(['\ufeff', sourceHTML], {
    type: 'application/msword;charset=utf-8',
  });
}

export interface CsvExportRow {
  newRoll?: number;
  sectionLabel: string;
  roll: number;
  category?: string;
  totalMarks?: number;
  failedSubjects?: number;
  gpa?: string;
  exempt: boolean;
  name: string;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildResultsCsv(rows: CsvExportRow[]): string {
  const headers = [
    'নতুন রোল',
    'শাখা',
    'রোল',
    'ক্যাটাগরি',
    'মোট নম্বর',
    'ফেইল বিষয়',
    'জিপিএ',
    'বিশেষ ছাড়',
    'নাম',
  ];

  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    const line = [
      r.newRoll !== undefined && r.newRoll !== null ? String(r.newRoll) : '',
      r.sectionLabel,
      String(r.roll),
      r.category ?? '',
      r.totalMarks !== undefined && r.totalMarks !== null ? String(r.totalMarks) : '',
      r.failedSubjects !== undefined && r.failedSubjects !== null ? String(r.failedSubjects) : '',
      r.gpa ?? '',
      r.exempt ? 'হ্যাঁ' : 'না',
      r.name,
    ]
      .map(escapeCsvCell)
      .join(',');
    lines.push(line);
  }

  return lines.join('\r\n');
}

export function generateCsvBlob(rows: CsvExportRow[]): Blob {
  const csv = buildResultsCsv(rows);
  return new Blob(['\ufeff', csv], {
    type: 'text/csv;charset=utf-8;',
  });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
