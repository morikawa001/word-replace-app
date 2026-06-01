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

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(file, 'utf-8');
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
    readFileAsText(csvFile),
  ]);

  const parsed = Papa.parse(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  if (parsed.errors.length) {
    throw new Error('CSVの読み込みに失敗しました。形式を確認してください。');
  }

  const rows = parsed.data.filter((row) => row['氏名']);
  if (!rows.length) {
    throw new Error('CSVに「氏名」列のデータがありません。');
  }

  const sourceZip = await JSZip.loadAsync(docxBuffer);
  const documentXmlFile = sourceZip.file('word/document.xml');
  if (!documentXmlFile) {
    throw new Error('DOCX内の word/document.xml が見つかりません。');
  }

  const originalDocumentXml = await documentXmlFile.async('string');
  const outputZip = new JSZip();

  for (const row of rows) {
    const name = String(row['氏名']).trim();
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
    setStatus('ZIPファイルを出力しました。', 'success');
  } catch (error) {
    setStatus(error.message || 'エラーが発生しました。', 'error');
  } finally {
    generateBtn.disabled = false;
  }
});
