// Pictures with words, drawn for the materials that show them: a storage
// unit's number plate, a pylon sign's face and a fascia sign in the brand's
// navy with its mark, an abstract picture for a wall, words painted on a
// floor.
import { seeded } from './patterns';

/** A sign's ground: deep navy, lighter toward the top, a lit cyan line along its foot. */
function brandGround(g: CanvasRenderingContext2D, W: number, H: number) {
    const ground = g.createLinearGradient(0, 0, 0, H);
    ground.addColorStop(0, '#18294a');
    ground.addColorStop(1, '#0b1424');
    g.fillStyle = ground;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#2fd0ff';
    g.fillRect(0, H - Math.max(4, H * 0.035), W, Math.max(4, H * 0.035));
}

/** The brand's mark: a shield in blue going to cyan, a white keyhole in it. */
function brandMark(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
) {
    const fill = g.createLinearGradient(x, y, x + size, y + size);
    fill.addColorStop(0, '#1f6bff');
    fill.addColorStop(1, '#22c3ff');
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(x + size * 0.5, y);
    g.lineTo(x + size, y + size * 0.16);
    g.lineTo(x + size, y + size * 0.52);
    g.quadraticCurveTo(x + size, y + size * 0.86, x + size * 0.5, y + size);
    g.quadraticCurveTo(x, y + size * 0.86, x, y + size * 0.52);
    g.lineTo(x, y + size * 0.16);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(x + size * 0.5, y + size * 0.42, size * 0.13, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(x + size * 0.45, y + size * 0.48);
    g.lineTo(x + size * 0.55, y + size * 0.48);
    g.lineTo(x + size * 0.6, y + size * 0.76);
    g.lineTo(x + size * 0.4, y + size * 0.76);
    g.closePath();
    g.fill();
}

/** Sets a bold sans font as large as `size` that keeps `text` within `room`, letters spaced by `spacing` em. */
function fitText(
    g: CanvasRenderingContext2D,
    text: string,
    room: number,
    size: number,
    weight: string,
    spacing: number,
) {
    let px = size;
    const set = () => {
        g.font = `${weight} ${px}px "Montserrat", "Helvetica Neue", Arial, sans-serif`;
        (
            g as CanvasRenderingContext2D & { letterSpacing?: string }
        ).letterSpacing = `${(px * spacing).toFixed(1)}px`;
    };
    set();

    while (px > 10 && g.measureText(text).width > room) {
        px -= 2;
        set();
    }
}

/** A unit's number plate: white letters on blue, on a 224 by 120 canvas. */
export function drawPlate(g: CanvasRenderingContext2D, text: string) {
    g.fillStyle = '#1f4fa8';
    g.fillRect(0, 0, 224, 120);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.strokeRect(8, 8, 208, 104);
    g.fillStyle = '#ffffff';
    g.font = 'bold 64px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text.slice(0, 6), 112, 64);
}

/** A pylon sign's face: its title and tagline (split by "|") down it, on a W by H canvas. */
export function drawSignFace(
    g: CanvasRenderingContext2D,
    words: string,
    W: number,
    H: number,
) {
    const [title, tagline] = words.split('|').map((one) => one.trim());
    brandGround(g, W, H);
    brandMark(g, W * 0.25, 60, W * 0.5);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = title.split(/\s+/).slice(0, 4);
    lines.forEach((line, k) => {
        fitText(g, line, W * 0.84, 58, '800', 0.06);
        g.fillText(line, W / 2, 330 + k * 72);
    });

    if (tagline) {
        g.fillStyle = '#7fdcff';
        tagline.split('·').forEach((line, k) => {
            fitText(g, line.trim(), W * 0.84, 26, '600', 0.2);
            g.fillText(
                line.trim(),
                W / 2,
                330 + lines.length * 72 + 30 + k * 40,
            );
        });
    }
}

/** A fascia sign's face: the mark, then its title and tagline across it, on a W by H canvas. */
export function drawFascia(
    g: CanvasRenderingContext2D,
    words: string,
    W: number,
    H: number,
) {
    const [title, tagline] = words.split('|').map((one) => one.trim());
    brandGround(g, W, H);
    const mark = H * 0.6;
    const pad = H * 0.2;
    brandMark(g, pad, (H - mark) / 2, mark);
    const left = pad * 2 + mark;
    const room = W - left - pad;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    fitText(g, title, room, tagline ? H * 0.36 : H * 0.44, '800', 0.06);
    g.fillText(title, left, tagline ? H * 0.4 : H * 0.53);

    if (tagline) {
        g.fillStyle = '#7fdcff';
        fitText(g, tagline, room, H * 0.15, '600', 0.28);
        g.fillText(tagline, left, H * 0.73);
    }
}

/** An abstract picture on a 256 square canvas, the same for the same seed. */
export function drawArt(g: CanvasRenderingContext2D, seed: string) {
    let hash = 0;

    for (const c of seed) {
        hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    }

    const random = seeded(hash || 7);
    const palettes = [
        ['#e9e3d6', '#1f2a44', '#c8a165', '#7d8a8f'],
        ['#efe9df', '#3d4a3f', '#b8643e', '#d9c7a3'],
        ['#ece8e1', '#2f3338', '#8fa3b0', '#d6b37a'],
    ];
    const colours = palettes[hash % palettes.length];

    g.fillStyle = colours[0];
    g.fillRect(0, 0, 256, 256);

    for (let k = 0; k < 4; k++) {
        g.fillStyle = colours[1 + (k % 3)];
        g.globalAlpha = 0.85;
        const x = random() * 160;
        const y = random() * 160;

        if (k % 2) {
            g.beginPath();
            g.arc(x + 48, y + 48, 24 + random() * 50, 0, Math.PI * 2);
            g.fill();
        } else {
            g.fillRect(x, y, 50 + random() * 110, 30 + random() * 90);
        }
    }

    g.globalAlpha = 1;
    g.strokeStyle = colours[1];
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(20, 40 + random() * 180);
    g.lineTo(236, 40 + random() * 180);
    g.stroke();
}

/** Words painted on a floor, yellow, on a 512 by 192 canvas. */
export function drawFloorWords(g: CanvasRenderingContext2D, words: string) {
    g.clearRect(0, 0, 512, 192);
    g.fillStyle = '#f2b90f';
    g.font = 'bold 84px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(words.toUpperCase().slice(0, 14), 256, 100, 490);
}
