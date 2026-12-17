// Generates small local attachments for device/emulator testing.
// Usage: node scripts/generate-test-attachments.mjs <output-dir>
import fs from "node:fs";
import path from "node:path";
import { Document, Packer, Paragraph, TextRun } from "docx";
import * as XLSX from "xlsx";
import PptxGenJS from "pptxgenjs";

const outDir = path.resolve(process.argv[2] || ".");
fs.mkdirSync(outDir, { recursive: true });
const out = (name) => path.join(outDir, name);

fs.writeFileSync(
  out("p4-note.txt"),
  "这是附件文本测试内容。P4-ATTACHMENT-TEXT-OK\n",
  "utf8",
);
fs.writeFileSync(
  out("p4-note.md"),
  "# P4 Markdown\n\n- 附件 Markdown 测试 P4-MD-OK\n",
  "utf8",
);

const doc = new Document({
  sections: [
    {
      children: [
        new Paragraph({
          children: [new TextRun("P4 Word 附件提取测试 P4-DOCX-OK")],
        }),
      ],
    },
  ],
});
fs.writeFileSync(out("p4-note.docx"), await Packer.toBuffer(doc));

const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(
  workbook,
  XLSX.utils.aoa_to_sheet([
    ["名称", "值"],
    ["P4附件", "P4-XLSX-OK"],
  ]),
  "TestSheet",
);
XLSX.writeFile(workbook, out("p4-note.xlsx"));

const pptx = new PptxGenJS();
const slide = pptx.addSlide();
slide.addText("P4 PPTX 附件提取 P4-PPTX-OK", { x: 1, y: 1, w: 8, h: 1 });
await pptx.writeFile({ fileName: out("p4-note.pptx") });

function makePdf(text) {
  const stream = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
fs.writeFileSync(out("p4-note.pdf"), makePdf("P4 PDF attachment test P4-PDF-OK"));

// 1 second, 16 kHz, mono, 16-bit PCM WAV with a soft tone.
function makeWav() {
  const sampleRate = 16000;
  const samples = sampleRate;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i += 1) {
    const value =
      Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.2 * 32767;
    buffer.writeInt16LE(Math.round(value), 44 + i * 2);
  }
  return buffer;
}
fs.writeFileSync(out("p4-note.wav"), makeWav());

console.log(`Test attachments written to ${outDir}`);
