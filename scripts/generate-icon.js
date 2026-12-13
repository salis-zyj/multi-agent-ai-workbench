// 由 build/icon.svg（文本源，C 科技节点风）生成 build/icon.png、app/icon.png、build/icon.ico。
// GitHub 连接器推不了二进制，CI 构建前靠 predist 自动重建，图标不依赖仓库里的二进制文件。
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svgPath = path.join(root, 'build', 'icon.svg');
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

// ICO 容器：每档一张 PNG（Windows Vista+ 支持 PNG 压缩图标条目）
function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + pngs.length * 16;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0); // 0 表示 256
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2); // palette
    e.writeUInt8(0, 3); // reserved
    e.writeUInt16LE(1, 4); // color planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    entries.push(e);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...pngs.map(p => p.data)]);
}

async function main() {
  let sharp;
  try {
    sharp = require('sharp');
  } catch (e) {
    console.error('缺少 sharp 依赖，请先 npm install（sharp 已声明在 devDependencies）');
    process.exit(1);
  }
  const svg = fs.readFileSync(svgPath);
  const png512 = await sharp(svg, { density: 288 }).resize(512, 512).png().toBuffer();
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.mkdirSync(path.join(root, 'app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), png512);
  fs.writeFileSync(path.join(root, 'app', 'icon.png'), png512);

  const pngs = [];
  for (const size of ICO_SIZES) {
    const data = await sharp(svg, { density: 288 }).resize(size, size).png().toBuffer();
    pngs.push({ size, data });
  }
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), buildIco(pngs));
  console.log('图标已生成：build/icon.png、app/icon.png（512×512），build/icon.ico（' + ICO_SIZES.join('/') + '）');
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exit(1); });
}
module.exports = { buildIco, ICO_SIZES };
