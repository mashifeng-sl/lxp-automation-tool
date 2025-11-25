const fs = require('fs');
const path = require('path');

// ICO 文件格式: 简化版本，创建一个 32x32 的单色图标
function createSimpleICO() {
  const iconSize = 32;
  const imageData = [];
  
  // 创建一个简单的 32x32 图标位图数据
  for (let y = 0; y < iconSize; y++) {
    for (let x = 0; x < iconSize; x++) {
      const cx = iconSize / 2;
      const cy = iconSize / 2;
      const dx = x - cx;
      const dy = y - cy;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      // 创建一个渐变圆形设计
      let r, g, b, a;
      
      if (distance < 12) {
        // 中心区域 - 白色
        r = 255; g = 255; b = 255; a = 255;
      } else if (distance < 15) {
        // 中间环 - 紫色
        r = 118; g = 75; b = 162; a = 255;
      } else if (distance < 16) {
        // 外环 - 蓝紫色
        r = 102; g = 126; b = 234; a = 255;
      } else {
        // 透明背景
        r = 0; g = 0; b = 0; a = 0;
      }
      
      // BGRA 格式
      imageData.push(b, g, r, a);
    }
  }
  
  const bitmapData = Buffer.from(imageData);
  const bitmapSize = bitmapData.length;
  
  // ICO 文件头 (6 bytes)
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);      // Reserved (must be 0)
  header.writeUInt16LE(1, 2);      // Type (1 = ICO)
  header.writeUInt16LE(1, 4);      // Number of images
  
  // ICONDIRENTRY (16 bytes)
  const dirEntry = Buffer.alloc(16);
  dirEntry.writeUInt8(iconSize, 0);    // Width
  dirEntry.writeUInt8(iconSize, 1);    // Height
  dirEntry.writeUInt8(0, 2);           // Color palette (0 = no palette)
  dirEntry.writeUInt8(0, 3);           // Reserved
  dirEntry.writeUInt16LE(1, 4);        // Color planes
  dirEntry.writeUInt16LE(32, 6);       // Bits per pixel
  dirEntry.writeUInt32LE(bitmapSize + 40, 8);  // Size of image data
  dirEntry.writeUInt32LE(22, 12);      // Offset to image data
  
  // BITMAPINFOHEADER (40 bytes)
  const bmpHeader = Buffer.alloc(40);
  bmpHeader.writeUInt32LE(40, 0);              // Header size
  bmpHeader.writeInt32LE(iconSize, 4);         // Width
  bmpHeader.writeInt32LE(iconSize * 2, 8);     // Height (x2 for mask)
  bmpHeader.writeUInt16LE(1, 12);              // Planes
  bmpHeader.writeUInt16LE(32, 14);             // Bits per pixel
  bmpHeader.writeUInt32LE(0, 16);              // Compression (0 = none)
  bmpHeader.writeUInt32LE(bitmapSize, 20);     // Image size
  bmpHeader.writeInt32LE(0, 24);               // X pixels per meter
  bmpHeader.writeInt32LE(0, 28);               // Y pixels per meter
  bmpHeader.writeUInt32LE(0, 32);              // Colors used
  bmpHeader.writeUInt32LE(0, 36);              // Important colors
  
  // 翻转图像数据 (BMP 格式要求从下到上)
  const flippedData = Buffer.alloc(bitmapSize);
  const rowSize = iconSize * 4;
  for (let y = 0; y < iconSize; y++) {
    const srcOffset = y * rowSize;
    const dstOffset = (iconSize - 1 - y) * rowSize;
    bitmapData.copy(flippedData, dstOffset, srcOffset, srcOffset + rowSize);
  }
  
  // 组合所有部分
  const icoFile = Buffer.concat([header, dirEntry, bmpHeader, flippedData]);
  
  return icoFile;
}

// 创建 ICO 文件
const icoBuffer = createSimpleICO();
const outputPath = path.join(__dirname, 'assets', 'icon.ico');

fs.writeFileSync(outputPath, icoBuffer);
console.log(`✓ ICO 文件已生成: ${outputPath}`);
