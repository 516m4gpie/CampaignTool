import type { LoadedMapImage } from './imageLoader';

const SAMPLE_WIDTH = 2400;
const SAMPLE_HEIGHT = 1600;

/**
 * Generates a high-resolution procedural cartographic reference sheet used only
 * when no local map image has been placed in references/ or opened by the GM.
 * It is NOT a campaign map and carries clear pixel calibration ticks for verifying
 * pan, zoom, and image-coordinate readout.
 */
export function createSampleCartographicMap(): LoadedMapImage {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for sample map.');
  }

  // Warm antique sea / parchment gradient
  const seaGrad = ctx.createRadialGradient(
    SAMPLE_WIDTH * 0.5,
    SAMPLE_HEIGHT * 0.48,
    180,
    SAMPLE_WIDTH * 0.5,
    SAMPLE_HEIGHT * 0.5,
    SAMPLE_WIDTH * 0.72,
  );
  seaGrad.addColorStop(0, '#d8cfb8');
  seaGrad.addColorStop(0.65, '#cbbda0');
  seaGrad.addColorStop(1, '#b8a684');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);

  // Subtle rhumb lines from compass center
  const compassX = 330;
  const compassY = 1260;
  ctx.save();
  ctx.strokeStyle = 'rgba(72, 56, 38, 0.11)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 16; i++) {
    const angle = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(compassX, compassY);
    ctx.lineTo(compassX + Math.cos(angle) * 2600, compassY + Math.sin(angle) * 2600);
    ctx.stroke();
  }
  ctx.restore();

  // Drawn landmass silhouette (sample placeholder geography)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(430, 310);
  ctx.bezierCurveTo(640, 175, 1080, 145, 1460, 215);
  ctx.bezierCurveTo(1740, 265, 2060, 235, 2190, 440);
  ctx.bezierCurveTo(2260, 620, 2150, 910, 2040, 1140);
  ctx.bezierCurveTo(1920, 1340, 1610, 1425, 1310, 1380);
  ctx.bezierCurveTo(1060, 1345, 920, 1175, 760, 1140);
  ctx.bezierCurveTo(560, 1095, 420, 975, 345, 775);
  ctx.bezierCurveTo(285, 610, 315, 415, 430, 310);
  ctx.closePath();

  // Coastal halo
  ctx.strokeStyle = 'rgba(84, 108, 116, 0.25)';
  ctx.lineWidth = 22;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(84, 108, 116, 0.14)';
  ctx.lineWidth = 44;
  ctx.stroke();

  // Landmass parchment fill
  const landGrad = ctx.createLinearGradient(350, 200, 2150, 1380);
  landGrad.addColorStop(0, '#efe5cb');
  landGrad.addColorStop(0.5, '#e7d9b8');
  landGrad.addColorStop(1, '#dfd0ab');
  ctx.fillStyle = landGrad;
  ctx.fill();

  // Crisp ink coastline
  ctx.strokeStyle = '#4c3b2a';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  // Secondary western isle
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(195, 430);
  ctx.bezierCurveTo(245, 380, 290, 455, 268, 540);
  ctx.bezierCurveTo(246, 615, 175, 600, 168, 520);
  ctx.closePath();
  ctx.fillStyle = '#eadec0';
  ctx.fill();
  ctx.strokeStyle = '#4c3b2a';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // Sample river systems
  ctx.save();
  ctx.strokeStyle = '#5f7e8a';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Main north-south river
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(1260, 320);
  ctx.bezierCurveTo(1210, 490, 1340, 650, 1280, 840);
  ctx.bezierCurveTo(1230, 990, 1120, 1120, 1140, 1320);
  ctx.stroke();

  // Eastern tributary
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(1820, 560);
  ctx.bezierCurveTo(1640, 620, 1490, 720, 1295, 795);
  ctx.stroke();

  // Western tributary
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(680, 470);
  ctx.bezierCurveTo(860, 560, 1020, 610, 1265, 675);
  ctx.stroke();
  ctx.restore();

  // Subtle mountain ridge chevrons
  const drawMountain = (mx: number, my: number, size: number) => {
    ctx.save();
    ctx.strokeStyle = '#5b4631';
    ctx.fillStyle = 'rgba(130, 106, 78, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - size, my + size * 0.65);
    ctx.lineTo(mx, my - size * 0.65);
    ctx.lineTo(mx + size, my + size * 0.65);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(mx, my - size * 0.65);
    ctx.lineTo(mx + size, my + size * 0.65);
    ctx.lineTo(mx + size * 0.15, my + size * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const peaks: Array<[number, number, number]> = [
    [1520, 420, 26],
    [1575, 455, 32],
    [1640, 430, 28],
    [1700, 475, 34],
    [1765, 450, 24],
    [1610, 505, 24],
    [1675, 530, 28],
    [740, 820, 24],
    [795, 855, 30],
    [855, 830, 22],
    [820, 900, 26],
  ];
  for (const [mx, my, size] of peaks) {
    drawMountain(mx, my, size);
  }

  // Sample fine detail markers (useful to check deep zoom sharpness)
  const samplePoints: Array<[number, number, string]> = [
    [1270, 770, 'RIVER CONFLUENCE (1270, 770)'],
    [760, 500, 'WESTERN UPLANDS (760, 500)'],
    [1680, 960, 'EASTERN MARCHES (1680, 960)'],
    [1180, 1140, 'SOUTHERN REACH (1180, 1140)'],
  ];
  ctx.save();
  for (const [px, py, label] of samplePoints) {
    ctx.fillStyle = '#6c2d23';
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f5ecd4';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '600 16px Georgia, "Times New Roman", serif';
    ctx.fillStyle = '#3a2c1e';
    ctx.textAlign = 'center';
    ctx.fillText(label, px, py - 14);
  }
  ctx.restore();

  // Ornate compass rose
  ctx.save();
  ctx.translate(compassX, compassY);
  ctx.strokeStyle = '#4c3b2a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 72, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const isCardinal = i % 2 === 0;
    const outerR = isCardinal ? 102 : 68;
    const innerR = 16;

    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -outerR);
    ctx.lineTo(innerR, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = '#4c3b2a';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -outerR);
    ctx.lineTo(-innerR, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = '#efe5cb';
    ctx.fill();
    ctx.strokeStyle = '#4c3b2a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  ctx.font = '700 22px Georgia, "Times New Roman", serif';
  ctx.fillStyle = '#3a2c1e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -122);
  ctx.fillText('S', 0, 122);
  ctx.fillText('E', 122, 0);
  ctx.fillText('W', -122, 0);
  ctx.restore();

  // Neatline border and pixel ruler ticks (every 200 px)
  const margin = 48;
  ctx.save();
  ctx.strokeStyle = '#4c3b2a';
  ctx.lineWidth = 3;
  ctx.strokeRect(margin, margin, SAMPLE_WIDTH - margin * 2, SAMPLE_HEIGHT - margin * 2);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(
    margin + 8,
    margin + 8,
    SAMPLE_WIDTH - (margin + 8) * 2,
    SAMPLE_HEIGHT - (margin + 8) * 2,
  );

  ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillStyle = '#4c3b2a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let x = 200; x < SAMPLE_WIDTH; x += 200) {
    ctx.beginPath();
    ctx.moveTo(x, margin);
    ctx.lineTo(x, margin + 14);
    ctx.moveTo(x, SAMPLE_HEIGHT - margin);
    ctx.lineTo(x, SAMPLE_HEIGHT - margin - 14);
    ctx.stroke();
    ctx.fillText(`${x}px`, x, margin - 16);
    ctx.fillText(`${x}px`, x, SAMPLE_HEIGHT - margin + 18);
  }

  for (let y = 200; y < SAMPLE_HEIGHT; y += 200) {
    ctx.beginPath();
    ctx.moveTo(margin, y);
    ctx.lineTo(margin + 14, y);
    ctx.moveTo(SAMPLE_WIDTH - margin, y);
    ctx.lineTo(SAMPLE_WIDTH - margin - 14, y);
    ctx.stroke();
    ctx.fillText(`${y}`, margin - 24, y);
    ctx.fillText(`${y}`, SAMPLE_WIDTH - margin + 24, y);
  }
  ctx.restore();

  // Cartouche plate explaining this is a sample test map
  const boxW = 680;
  const boxH = 148;
  const boxX = SAMPLE_WIDTH - boxW - 92;
  const boxY = SAMPLE_HEIGHT - boxH - 92;

  ctx.save();
  ctx.fillStyle = 'rgba(244, 236, 214, 0.94)';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#4c3b2a';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(boxX, boxY, boxW, boxH);
  ctx.lineWidth = 1;
  ctx.strokeRect(boxX + 7, boxY + 7, boxW - 14, boxH - 14);

  ctx.fillStyle = '#2d2115';
  ctx.textAlign = 'center';
  ctx.font = '700 26px Georgia, "Times New Roman", serif';
  ctx.fillText('C1028 — SAMPLE CARTOGRAPHIC SHEET', boxX + boxW / 2, boxY + 48);

  ctx.fillStyle = '#4c3b2a';
  ctx.font = '18px Georgia, "Times New Roman", serif';
  ctx.fillText(
    'No local map image found in references/. Open or drop your map image to view it.',
    boxX + boxW / 2,
    boxY + 86,
  );

  ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillStyle = '#6a553d';
  ctx.fillText(
    `Synthetic test canvas · ${SAMPLE_WIDTH} × ${SAMPLE_HEIGHT} px · Read-only image viewer`,
    boxX + boxW / 2,
    boxY + 118,
  );
  ctx.restore();

  return {
    id: 'sample:cartographic-sheet',
    name: 'Sample Cartographic Sheet (Built-in)',
    source: 'sample',
    width: SAMPLE_WIDTH,
    height: SAMPLE_HEIGHT,
    element: canvas,
  };
}
