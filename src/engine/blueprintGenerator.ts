export function generateSampleBlueprintDataUrl(): {
  dataUrl: string;
  aspect: number;
} {
  const width = 640;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', aspect: 1 };

  // Blueprint dark cyan-slate paper
  ctx.fillStyle = '#0f1c2e';
  ctx.fillRect(0, 0, width, height);

  // Fine grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 1;
  const step = 32;
  for (let x = 0; x <= width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Center symmetry axis
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.7)';
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width / 2, 24);
  ctx.lineTo(width / 2, height - 24);
  ctx.stroke();
  ctx.setLineDash([]);

  // Symmetrical Stylized Helmet / Mech Bust Orthographic Silhouette
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 3;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';

  ctx.beginPath();
  ctx.moveTo(width / 2, 90);
  ctx.lineTo(width / 2 + 80, 105);
  ctx.lineTo(width / 2 + 128, 175);
  ctx.lineTo(width / 2 + 142, 285);
  ctx.lineTo(width / 2 + 115, 370);
  ctx.lineTo(width / 2 + 72, 420);
  ctx.lineTo(width / 2 + 150, 475);
  ctx.lineTo(width / 2 + 165, 560);
  ctx.lineTo(width / 2 - 165, 560);
  ctx.lineTo(width / 2 - 150, 475);
  ctx.lineTo(width / 2 - 72, 420);
  ctx.lineTo(width / 2 - 115, 370);
  ctx.lineTo(width / 2 - 142, 285);
  ctx.lineTo(width / 2 - 128, 175);
  ctx.lineTo(width / 2 - 80, 105);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Visor & Inner guide lines
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 108, 245);
  ctx.lineTo(width / 2 - 35, 265);
  ctx.lineTo(width / 2 + 35, 265);
  ctx.lineTo(width / 2 + 108, 245);
  ctx.lineTo(width / 2 + 95, 295);
  ctx.lineTo(width / 2, 310);
  ctx.lineTo(width / 2 - 95, 295);
  ctx.closePath();
  ctx.stroke();

  // Dimension ticks
  ctx.fillStyle = 'rgba(125, 211, 252, 0.75)';
  ctx.font = '600 14px monospace';
  ctx.fillText('FRONT REF · SYMMETRY X', 24, 34);

  return { dataUrl: canvas.toDataURL('image/png'), aspect: 1 };
}
