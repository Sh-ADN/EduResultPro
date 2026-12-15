import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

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
  const classLabel = safeClass === '১০ম' ? '১০ম_শ্রেণি' : (safeClass ? `${safeClass}_শ্রেণী` : '');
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
  wrapper.style.fontFamily =
    "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Bengali', 'Hind Siliguri', sans-serif";

  const clone = sourceElement.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.className = 'bg-white text-black font-sans relative';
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

/**
 * Generates a genuine A4 (210mm x 297mm) PDF Blob directly in the browser
 * without invoking window.print().
 */
export async function generateA4PdfBlob(sourceElement: HTMLElement): Promise<Blob> {
  const offscreenContainer = buildA4CloneContainer(sourceElement);
  document.body.appendChild(offscreenContainer);

  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const scale = 2.5;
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

/**
 * Generates an MS Word (.doc) Blob from #printable-area.
 */
export function generateDocBlob(sourceElement: HTMLElement): Blob {
  const header = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
  <head>
    <meta charset='utf-8'>
    <title>Result Sheet</title>
    <style>
      @page { size: A4 portrait; margin: 1.5cm; }
      body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: black; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
      th, td { border: 1px solid black; padding: 8px; text-align: center; }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .font-bold { font-weight: bold; }
      .font-semibold { font-weight: 600; }
      .font-medium { font-weight: 500; }
      .mb-10 { margin-bottom: 40px; }
      .mb-6 { margin-bottom: 24px; }
      .mb-5 { margin-bottom: 20px; }
      .mb-3 { margin-bottom: 12px; }
      .mb-2 { margin-bottom: 8px; }
      .mt-14 { margin-top: 56px; }
      .underline { text-decoration: underline; }
      .text-justify { text-align: justify; line-height: 1.8; }
      .date-box { border: 1px solid black; display: inline-block; width: 30px; height: 20px; margin-left: 4px; vertical-align: middle; }
      .date-box-lg { border: 1px solid black; display: inline-block; width: 45px; height: 20px; margin-left: 4px; vertical-align: middle; }
    </style>
  </head><body>`;
  const footer = '</body></html>';

  const clone = sourceElement.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[data-input-sizer="true"]').forEach((el) => el.remove());
  const liveInputs = sourceElement.querySelectorAll('input');
  const cloneInputs = clone.querySelectorAll('input');

  cloneInputs.forEach((cloneInput, idx) => {
    const liveValue = liveInputs[idx]?.value || '';
    const span = document.createElement('span');
    if (cloneInput.getAttribute('data-table-student-input') === 'true') {
      span.textContent = liveValue;
    } else {
      span.setAttribute('style', 'text-decoration: underline;');
      span.innerHTML = liveValue
        ? `${liveValue} &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;`
        : '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;';
    }
    cloneInput.parentNode?.replaceChild(span, cloneInput);
  });

  const sourceHTML = header + clone.innerHTML + footer;
  return new Blob(['\ufeff', sourceHTML], {
    type: 'application/msword;charset=utf-8',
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
