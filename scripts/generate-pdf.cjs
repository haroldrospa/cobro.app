const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const htmlPath = path.resolve(__dirname, '../public/presentacion-cobroapp.html');
const pdfPath = path.resolve(__dirname, '../public/CobroApp-Presentacion-Comercial.pdf');
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

const args = [
  '--headless',
  '--disable-gpu',
  `--print-to-pdf="${pdfPath}"`,
  '--no-pdf-header-footer',
  `"${fileUrl}"`
];

const fullCmd = `"${edgePath}" ${args.join(' ')}`;
console.log('Generating PDF...');
try {
  execSync(fullCmd, { stdio: 'inherit' });
  if (fs.existsSync(pdfPath)) {
    console.log('SUCCESS! PDF generated at:', pdfPath);
    console.log('File size:', fs.statSync(pdfPath).size, 'bytes');
  } else {
    console.error('PDF file was not created');
  }
} catch (err) {
  console.error('Failed to execute command:', err.message);
}
