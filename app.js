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

/**
 * CSVをUTF-8またはShift-JISで読み込む。
 * BOM付きUTF-8 / 通常UTF-8 / Shift-JIS を自動判別する。
 */
function readCsvFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const buf = reader.result;
      const bytes = new Uint8Array(buf);

      // BOM付きUTF-8判定 (EF BB BF)
      if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        const text = new TextDecoder('utf-8').decode(bytes.slice(3));
        resolve(text);
        return;
      }

      // UTF-8として試みる
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        resolve(text);
      } catch {
        // 失敗したらShift-JISとして読み直す
        const text = new TextDecoder('shift-jis').decode(bytes);
        resolve(text);
      }
    };
    reader.readAsArrayBuffer(file);
  });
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
    throw new Error('CSVファイルを選択してください。');
  }

  const [docxBuffer, csvText] = await Promise.all([
    readFileAsArrayBuffer(docxFile),
    readCsvFile(csvFile),
  ]);

  // PapaParse: errors があっても data は有効なので除去してチェックしない
  const parsed = Papa.parse(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  if (!parsed.data || parsed.data.length === 0) {
    throw new Error('CSVにデータ行がありません。');
  }

  // ヘッダー名を診断用に表示してから氏名列を探す
  const headers = Object.keys(parsed.data[0]);
  const nameKey = headers.find((h) => h.replace(/\s/g, '') === '氏名');
  if (!nameKey) {
    throw new Error(
      `CSVに「氏名」列が見つかりません。検出された列名: ${headers.join(', ')}`
    );
  }

  const rows = parsed.data.filter((row) => row[nameKey] && String(row[nameKey]).trim());
  if (!rows.length) {
    throw new Error('「氏名」列にデータがありません。');
  }

  const sourceZip = await JSZip.loadAsync(docxBuffer);
  const documentXmlFile = sourceZip.file('word/document.xml');
  if (!documentXmlFile) {
    throw new Error('DOCX内の word/document.xml が見つかりません。.docx ファイルか確認してください。');
  }

  const originalDocumentXml = await documentXmlFile.async('string');
  const outputZip = new JSZip();

  for (const row of rows) {
    const name = String(row[nameKey]).trim();
    if (!name) continue;

    const clonedZip = await JSZip.loadAsync(docxBuffer);
    const replacedXml = replaceNameInDocumentXml(originalDocumentXml, name);
    clonedZip.file('word/document.xml', replacedXml);

    const outputBuffer = await clonedZip.generateAsync({ type: 'blob' });
    const fileName = `${name}_様_受講証_${date}.docx`;
    outputZip.file(fileName, outputBuffer);
  }

  const zipBlob = await outputZip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `受講証_${date}.zip`);
}

generateBtn.addEventListener('click', async () => {
  try {
    setStatus('生成中です...');
    generateBtn.disabled = true;
    await generateDocuments();
    setStatus(`ZIPファイルを出力しました。`, 'success');
  } catch (error) {
    setStatus(error.message || 'エラーが発生しました。', 'error');
  } finally {
    generateBtn.disabled = false;
  }
});
