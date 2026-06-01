const dateInput = document.getElementById('dateInput');
const docxInput = document.getElementById('docxInput');
const csvInput = document.getElementById('csvInput');
const generateBtn = document.getElementById('generateBtn');
const statusEl = document.getElementById('status');

function setStatus(message, type = '') {
  statusEl.textContent = message;
  statusEl.className = `status ${type}`.trim();
}

function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

async function readCsvOrExcel(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const buf = await readFileAsArrayBuffer(file);

  if (ext === 'xlsx' || ext === 'xls') {
    const workbook = XLSX.read(new Uint8Array(buf), { type: 'array' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
    if (json.length < 2) throw new Error('Excelにデータがありません。');
    const headers = json[0].map(String);
    const rows = json.slice(1).map((row) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] !== undefined ? row[i] : ''; });
      return obj;
    });
    return { headers, rows };
  }

  const bytes = new Uint8Array(buf);
  let text;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    text = new TextDecoder('utf-8').decode(bytes.slice(3));
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('shift-jis').decode(bytes);
    }
  }

  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
  if (!parsed.data || parsed.data.length === 0) {
    throw new Error('CSVにデータ行がありません。');
  }
  const headers = Object.keys(parsed.data[0]);
  return { headers, rows: parsed.data };
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function replaceNameInDocumentXml(xmlText, name) {
  const escapedName = escapeXml(name);
  return xmlText.replace(/氏名/g, escapedName);
}

async function docxToPdf(docxBuffer) {
  const arrayBuffer = docxBuffer instanceof ArrayBuffer ? docxBuffer : await new Response(docxBuffer).arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const html = result.value;

  const container = document.createElement('div');
  container.innerHTML = `
    <style>
      body { font-family: "Noto Sans JP", "MS Gothic", sans-serif; font-size: 12pt; line-height: 1.6; }
      p { margin: 0 0 8pt 0; }
    </style>
    <div style="padding: 40px; background: #fff; color: #000;">${html}</div>
  `;
  container.style.position = 'absolute';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = '794px';
  document.body.appendChild(container);

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  await new Promise(r => setTimeout(r, 300));

  const canvas = await html2canvas(container, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    width: 794,
    windowWidth: 794,
  });

  document.body.removeChild(container);

  const imgData = canvas.toDataURL('image/png');
  const pdf = new jspdf.jsPDF('p', 'mm', 'a4');
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imgWidth = pageWidth;
  const imgHeight = (canvas.height * imgWidth) / canvas.width;

  let heightLeft = imgHeight;
  let position = 0;

  pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
  heightLeft -= pageHeight;

  while (heightLeft > 0) {
    position = heightLeft - imgHeight;
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;
  }

  return pdf.output('blob');
}

async function generateDocuments() {
  const date = dateInput.value.trim();
  const docxFile = docxInput.files[0];
  const csvFile = csvInput.files[0];

  if (!/^\d{8}$/.test(date)) {
    throw new Error('日付は YYYYMMDD 形式で入力してください。');
  }
  if (!docxFile) {
    throw new Error('Wordファイルを選択してください。');
  }
  if (!csvFile) {
    throw new Error('CSVまたはExcelファイルを選択してください。');
  }

  const [docxBuffer, table] = await Promise.all([
    readFileAsArrayBuffer(docxFile),
    readCsvOrExcel(csvFile),
  ]);

  const { headers, rows } = table;
  const nameKey = headers.find((h) => String(h).replace(/\s/g, '') === '氏名');

  if (!nameKey) {
    throw new Error(`「氏名」列が見つかりません。検出された列名: ${headers.join(', ')}`);
  }

  const nameRows = rows.filter((row) => row[nameKey] && String(row[nameKey]).trim());
  if (!nameRows.length) {
    throw new Error('「氏名」列にデータがありません。');
  }

  const sourceZip = await JSZip.loadAsync(docxBuffer);
  const documentXmlFile = sourceZip.file('word/document.xml');
  if (!documentXmlFile) {
    throw new Error('DOCX内の word/document.xml が見つかりません。');
  }

  const originalDocumentXml = await documentXmlFile.async('string');
  const outputZip = new JSZip();

  let processed = 0;
  for (const row of nameRows) {
    const name = String(row[nameKey]).trim();
    if (!name) continue;

    const clonedZip = await JSZip.loadAsync(docxBuffer);
    const replacedXml = replaceNameInDocumentXml(originalDocumentXml, name);
    clonedZip.file('word/document.xml', replacedXml);

    const replacedDocxBlob = await clonedZip.generateAsync({ type: 'blob' });
    const replacedDocxBuffer = await replacedDocxBlob.arrayBuffer();
    const pdfBlob = await docxToPdf(replacedDocxBuffer);

    const fileName = `${name}_様_受講証_${date}.pdf`;
    outputZip.file(fileName, pdfBlob);

    processed++;
    setStatus(`PDF生成中… ${processed} / ${nameRows.length} 件`);
  }

  const zipBlob = await outputZip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `受講証_${date}.zip`);
}

generateBtn.addEventListener('click', async () => {
  try {
    setStatus('準備中…');
    generateBtn.disabled = true;
    await generateDocuments();
    setStatus('ZIPファイル（PDF入り）を出力しました。', 'success');
  } catch (error) {
    setStatus(error.message || 'エラーが発生しました。', 'error');
  } finally {
    generateBtn.disabled = false;
  }
});
