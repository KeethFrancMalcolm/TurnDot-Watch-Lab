const path = require('node:path');
const fs = require('node:fs');
const { rcedit } = require('rcedit');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const iconPath = path.resolve(__dirname, '..', 'build', 'icon.ico');
  if (!fs.existsSync(exePath)) return;

  console.log(`Embedding icon and Windows version metadata into ${exePath}...`);
  await rcedit(exePath, {
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    'file-version': '1.1.0.0',
    'product-version': '1.1.0.0',
    'version-string': {
      CompanyName: 'TurnDot Watch Lab Contributors',
      FileDescription: 'TurnDot Watch Lab — CMF Watch 3 Pro Development Environment (v1.1.0 Unsigned)',
      ProductName: 'TurnDot Watch Lab',
      InternalName: 'TurnDot-Watch-Lab',
      OriginalFilename: 'TurnDot-Watch-Lab.exe',
      LegalCopyright: 'AGPL-3.0 — Unofficial CMF Watch 3 Pro Virtual Lab',
    },
  });
};
