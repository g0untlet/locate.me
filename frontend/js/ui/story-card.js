/* ==========================================================================
   locate.me – Collection Story Card (R5)
   Generates a 1080×1350 (4:5) keepsake card of a collection entirely on the
   device (Canvas; photos are fetched through the existing authenticated photo
   endpoint and never uploaded). The card uses a restrained editorial layout:
   title/date + minimal stats, a 1–6 photo grid with embedded stop number and
   per-stop metadata (place, note, weather, altitude), and a clean
   OpenStreetMap panel with numbered stops and attribution only — localized
   in EN/DE/ES/FR with light and dark palettes.
   ========================================================================== */
import { t } from '../i18n.js';
import { apiFetchPhoto } from '../api.js';
import { escapeHtml, getWeatherText } from '../utils.js';

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;
const MARGIN = 56;
const CONTENT_WIDTH = CARD_WIDTH - MARGIN * 2;
const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

const PALETTES = {
    light: {
        background: '#f8fafc',
        panel: '#ffffff',
        panelBorder: '#e2e8f0',
        text: '#1e293b',
        strong: '#000000',
        muted: '#64748b',
        accent: '#1a5f8c',
        accentSoft: '#e0f2fe',
        primary: '#72b2dc',
        onAccent: '#f8fafc',
        grid: 'rgba(114, 178, 220, 0.18)',
        mapOverlay: 'rgba(248, 250, 252, 0.08)',
        arc: '#1a5f8c',
        arcHalo: 'rgba(255, 255, 255, 0.92)'
    },
    dark: {
        background: '#0f172a',
        panel: '#1e293b',
        panelBorder: '#334155',
        text: '#e2e8f0',
        strong: '#f8fafc',
        muted: '#94a3b8',
        accent: '#7ec8e3',
        accentSoft: '#1e3a4f',
        primary: '#72b2dc',
        onAccent: '#1e293b',
        grid: 'rgba(126, 200, 227, 0.13)',
        mapOverlay: 'rgba(15, 23, 42, 0.58)',
        arc: '#7ec8e3',
        arcHalo: 'rgba(15, 23, 42, 0.92)'
    }
};

const MAP_HEIGHT = 240;
const MAP_HEIGHT_COMPACT = 200;
const MAP_HEIGHT_FALLBACK = 340;
const MAP_TOP_PAD = 44;
const MAP_BOTTOM_PAD = 46;
const MAP_SIDE_PAD = 64;
const TILE_SIZE = 256;
const MAX_MAP_ZOOM = 15;
const TILE_LOAD_TIMEOUT_MS = 4500;
const MAX_PHOTOS = 6;
const PHOTO_GAP = 14;
const PHOTO_RADIUS = 24;
const MAP_RADIUS = 24;
const tileCache = new Map();

function font(weight, size, italic = false) {
    return `${italic ? 'italic ' : ''}${weight} ${size}px ${FONT_FAMILY}`;
}

function roundRectPath(ctx, x, y, width, height, radius) {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
}

function wrapAllLines(ctx, text, maxWidth) {
    const source = String(text || '').trim();
    if (!source) return [];
    const words = source.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxWidth) {
            line = candidate;
            continue;
        }
        if (line) {
            lines.push(line);
            line = '';
        }
        if (ctx.measureText(word).width <= maxWidth) {
            line = word;
            continue;
        }
        let chunk = '';
        for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
                chunk += ch;
            } else {
                if (chunk) lines.push(chunk);
                chunk = ch;
            }
        }
        line = chunk;
    }
    if (line) lines.push(line);
    return lines;
}

function ellipsizeLine(ctx, line, maxWidth) {
    if (ctx.measureText(line).width <= maxWidth) return line;
    let out = line;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
        out = out.slice(0, -1);
    }
    return `${out.trimEnd()}…`;
}

function fitTitle(ctx, text, maxWidth, maxLines, maxSize = 68, minSize = 40) {
    let size = maxSize;
    while (size >= minSize) {
        ctx.font = font(700, size);
        const lines = wrapAllLines(ctx, text, maxWidth);
        if (lines.length <= maxLines) {
            return { size, lines };
        }
        size -= 4;
    }
    ctx.font = font(700, minSize);
    const all = wrapAllLines(ctx, text, maxWidth);
    const lines = all.slice(0, maxLines);
    if (all.length > maxLines) {
        lines[lines.length - 1] = ellipsizeLine(ctx, lines[lines.length - 1], maxWidth);
    }
    return { size: minSize, lines };
}

function drawBrand(ctx, x, y, palette, size = 34) {
    const mark = size + 4;
    const top = y - mark + 4;
    roundRectPath(ctx, x, top, mark, mark, Math.round(mark * 0.27));
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + mark / 2, top + mark * 0.42, mark * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = palette.background;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + mark * 0.32, top + mark * 0.56);
    ctx.lineTo(x + mark * 0.5, top + mark * 0.8);
    ctx.lineTo(x + mark * 0.68, top + mark * 0.56);
    ctx.closePath();
    ctx.fillStyle = palette.background;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + mark / 2, top + mark * 0.42, mark * 0.08, 0, Math.PI * 2);
    ctx.fillStyle = palette.primary;
    ctx.fill();

    const textX = x + mark + 12;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(700, size);
    ctx.fillStyle = palette.strong;
    ctx.fillText('locate', textX, y);
    const locateWidth = ctx.measureText('locate').width;
    ctx.fillStyle = palette.primary;
    ctx.font = font(500, size);
    ctx.fillText('.me', textX + locateWidth, y);
}

function drawNumberBadge(ctx, x, y, number, radius, palette, options = {}) {
    const ring = options.ring || palette.background;
    const ringWidth = options.ringWidth || 3.5;
    if (options.shadow) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
        ctx.shadowBlur = 9;
        ctx.shadowOffsetY = 2;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = palette.accent;
        ctx.fill();
        ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = ringWidth;
    ctx.stroke();
    ctx.fillStyle = palette.onAccent;
    ctx.font = font(700, options.fontSize || Math.round(radius * 0.9));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), x, y + 1);
}

function drawWeatherGlyph(ctx, code, cx, cy, size, palette) {
    const cloudPath = new Path2D('M17.5 19A3.5 3.5 0 0 0 21 15.5c0-2.79-2.54-4.5-5-4.5-.42-1.03-1.42-2.5-3.5-2.5a4.5 4.5 0 0 0-4.5 4.5c0 .14 0 .27.02.4A4 4 0 0 0 4 17a3.5 3.5 0 0 0 3.5 3.5h10z');
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = palette.accent;
    ctx.fillStyle = palette.accent;
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const sun = (sx, sy, r) => {
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
            const angle = (Math.PI * 2 * i) / 8;
            ctx.beginPath();
            ctx.moveTo(sx + Math.cos(angle) * (r + 1.8), sy + Math.sin(angle) * (r + 1.8));
            ctx.lineTo(sx + Math.cos(angle) * (r + 3.8), sy + Math.sin(angle) * (r + 3.8));
            ctx.stroke();
        }
    };
    const cloud = () => {
        ctx.stroke(cloudPath);
        ctx.strokeStyle = palette.accent;
    };
    const rainLines = () => {
        for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.moveTo(8 + i * 3.6, 20);
            ctx.lineTo(7 + i * 3.6, 22.5);
            ctx.stroke();
        }
    };
    const snowFlakes = () => {
        for (let i = 0; i < 3; i++) {
            const fx = 8 + i * 4;
            const fy = 21;
            ctx.beginPath();
            ctx.moveTo(fx - 1.3, fy);
            ctx.lineTo(fx + 1.3, fy);
            ctx.moveTo(fx, fy - 1.3);
            ctx.lineTo(fx, fy + 1.3);
            ctx.stroke();
        }
    };

    if (code === 0) {
        sun(12, 12, 4.5);
    } else if (code === 1 || code === 2) {
        sun(16.5, 7.5, 2.9);
        ctx.save();
        ctx.translate(1.6, 1.2);
        ctx.scale(0.84, 0.84);
        ctx.stroke(cloudPath);
        ctx.restore();
    } else if (code >= 45 && code <= 48) {
        cloud();
        ctx.beginPath();
        ctx.moveTo(4.5, 21.5);
        ctx.lineTo(19.5, 21.5);
        ctx.moveTo(7, 23.2);
        ctx.lineTo(17, 23.2);
        ctx.stroke();
    } else if (code === 51 || code === 53 || code === 55) {
        cloud();
        rainLines();
    } else if (code === 56 || code === 57 || (code >= 61 && code <= 67)) {
        cloud();
        rainLines();
    } else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
        cloud();
        snowFlakes();
    } else if (code >= 80 && code <= 82) {
        cloud();
        rainLines();
    } else if (code >= 95) {
        cloud();
        ctx.beginPath();
        ctx.moveTo(12.5, 19.5);
        ctx.lineTo(10, 22.3);
        ctx.lineTo(12.6, 22.3);
        ctx.lineTo(11, 24);
        ctx.stroke();
    } else {
        cloud();
    }
    ctx.restore();
}

function drawMountainGlyph(ctx, cx, cy, size, palette) {
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = palette.accent;
    ctx.fillStyle = palette.accent;
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(2, 20);
    ctx.lineTo(9, 7);
    ctx.lineTo(13, 14);
    ctx.lineTo(16, 10);
    ctx.lineTo(22, 20);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(7.2, 11.5);
    ctx.lineTo(9, 8.5);
    ctx.lineTo(10.8, 11.5);
    ctx.stroke();
    ctx.restore();
}

function weatherContentFromStop(stop) {
    const source = stop || {};
    const rawCode = source.weatherCode !== undefined && source.weatherCode !== null
        ? parseInt(source.weatherCode, 10) : NaN;
    const weatherCode = Number.isFinite(rawCode) ? rawCode : null;
    let condition = '';
    if (weatherCode !== null) {
        const text = getWeatherText(weatherCode);
        if (text !== t('weather.unknown')) condition = text;
    }
    const tempValue = parseFloat(source.temperature);
    const temperature = Number.isFinite(tempValue) ? `${Math.round(tempValue)} °C` : '';
    const elevationValue = parseFloat(source.elevation);
    let altitude = '';
    if (Number.isFinite(elevationValue)) {
        const meters = Math.round(elevationValue);
        altitude = meters < 0
            ? t('moment.belowSea', { value: Math.abs(meters) })
            : t('moment.aboveSea', { value: meters });
    }
    return { weatherCode, condition, temperature, altitude };
}

/* Draws the inline weather + altitude row (weather glyph/temp/condition on
   the left, altitude glyph/value right-aligned) and returns whether anything
   was drawn. Callers set yCenter; the helper restores the canvas state. */
function drawWeatherRow(ctx, weather, x, yCenter, width, options = {}) {
    const hasWeather = weather.weatherCode !== null || Boolean(weather.temperature) || Boolean(weather.condition);
    const hasAltitude = Boolean(weather.altitude);
    if (!hasWeather && !hasAltitude) return false;

    const glyphSize = options.glyphSize || 22;
    const fontSize = options.fontSize || 22;
    const accent = options.accent || '#f8fafc';
    const strongColor = options.strongColor || '#f8fafc';
    const mutedColor = options.mutedColor || 'rgba(248, 250, 252, 0.82)';
    const glyphPalette = { accent };

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    let altWidth = 0;
    if (hasAltitude) {
        ctx.font = font(500, fontSize);
        altWidth = glyphSize + 7 + ctx.measureText(weather.altitude).width;
        const altX = x + width - altWidth;
        drawMountainGlyph(ctx, altX + glyphSize / 2, yCenter, glyphSize, glyphPalette);
        ctx.fillStyle = mutedColor;
        ctx.font = font(500, fontSize);
        ctx.fillText(weather.altitude, altX + glyphSize + 7, yCenter + 1);
    }

    if (hasWeather) {
        const leftWidth = width - (hasAltitude ? altWidth + 16 : 0);
        const limitX = x + Math.max(0, leftWidth);
        let cursorX = x;
        if (weather.weatherCode !== null && leftWidth > glyphSize) {
            drawWeatherGlyph(ctx, weather.weatherCode, cursorX + glyphSize / 2, yCenter, glyphSize, glyphPalette);
            cursorX += glyphSize + 7;
        }
        if (weather.temperature && cursorX < limitX) {
            ctx.font = font(700, fontSize);
            ctx.fillStyle = strongColor;
            const tempText = ellipsizeLine(ctx, weather.temperature, Math.max(20, limitX - cursorX));
            ctx.fillText(tempText, cursorX, yCenter + 1);
            cursorX += ctx.measureText(tempText).width + 7;
        }
        if (weather.condition && cursorX < limitX - 10) {
            ctx.font = font(500, fontSize);
            ctx.fillStyle = mutedColor;
            const remaining = limitX - cursorX;
            ctx.fillText(ellipsizeLine(ctx, weather.condition, remaining), cursorX, yCenter + 1);
        }
    }
    ctx.restore();
    return true;
}

function drawMorePill(ctx, x, y, label, compact) {
    const fontSize = compact ? 15 : 16;
    const pillHeight = compact ? 28 : 30;
    ctx.save();
    ctx.font = font(600, fontSize);
    const textWidth = ctx.measureText(label).width;
    const pillWidth = textWidth + 22;
    const pillX = x - pillWidth;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
    ctx.shadowBlur = 9;
    ctx.shadowOffsetY = 2;
    roundRectPath(ctx, pillX, y, pillWidth, pillHeight, pillHeight / 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.restore();
    ctx.font = font(600, fontSize);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + pillWidth / 2, y + pillHeight / 2 + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawPhotoMeta(ctx, meta, x, y, width, height, pad, compact) {
    const source = meta || {};
    const weather = weatherContentFromStop(source);
    const comment = String(source.comment || '').trim();
    const address = String(source.address || '').trim();

    const addressSize = compact ? 25 : 31;
    const noteSize = compact ? 21 : 25;
    const noteLineHeight = compact ? 25 : 30;
    const metaFontSize = compact ? 20 : 23;
    const glyphSize = compact ? 21 : 24;
    const rowHeight = compact ? 24 : 28;
    const gap = compact ? 5 : 7;

    ctx.font = font(600, addressSize);
    const addressText = ellipsizeLine(ctx, address, width - pad * 2);

    let noteLines = [];
    if (comment) {
        ctx.font = font(500, noteSize, true);
        const maxWidth = width - pad * 2;
        const all = wrapAllLines(ctx, `“${comment}”`, maxWidth);
        const maxLines = compact ? 1 : 2;
        noteLines = all.slice(0, maxLines);
        if (all.length > maxLines) {
            noteLines[noteLines.length - 1] = ellipsizeLine(ctx, noteLines[noteLines.length - 1], maxWidth);
        }
    }

    const hasWeatherRow = weather.weatherCode !== null
        || Boolean(weather.temperature) || Boolean(weather.condition) || Boolean(weather.altitude);
    const addressBox = addressSize + 6;
    let blockHeight = addressBox;
    if (hasWeatherRow) blockHeight += gap + rowHeight;
    if (noteLines.length) blockHeight += gap + noteLines.length * noteLineHeight;

    let cursor = y + height - pad - blockHeight;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(600, addressSize);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(addressText, x + pad, cursor + addressSize);
    cursor += addressBox;

    if (hasWeatherRow) {
        cursor += gap;
        drawWeatherRow(ctx, weather, x + pad, cursor + rowHeight / 2, width - pad * 2, {
            glyphSize,
            fontSize: metaFontSize,
            accent: '#f8fafc',
            strongColor: '#f8fafc',
            mutedColor: 'rgba(248, 250, 252, 0.84)'
        });
        cursor += rowHeight;
    }

    if (noteLines.length) {
        cursor += gap;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(500, noteSize, true);
        ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
        noteLines.forEach((line, index) => {
            ctx.fillText(line, x + pad, cursor + noteLineHeight - (compact ? 6 : 7) + index * noteLineHeight);
        });
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawPhotoTile(ctx, photo, x, y, width, height, radius, palette, compact) {
    const img = photo.img;
    if (!img) return;

    ctx.save();
    roundRectPath(ctx, x, y, width, height, radius);
    ctx.clip();
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (iw && ih) {
        const boxRatio = width / height;
        const imgRatio = iw / ih;
        let sx = 0;
        let sy = 0;
        let sw = iw;
        let sh = ih;
        if (imgRatio > boxRatio) {
            sw = ih * boxRatio;
            sx = (iw - sw) / 2;
        } else {
            sh = iw / boxRatio;
            sy = (ih - sh) * 0.42;
        }
        ctx.drawImage(img, sx, sy, sw, sh, x, y, width, height);
    }
    const scrimHeight = Math.min(height, Math.max(170, Math.min(340, height * 0.68)));
    const scrimTop = y + height - scrimHeight;
    const gradient = ctx.createLinearGradient(0, scrimTop, 0, y + height);
    gradient.addColorStop(0, 'rgba(15, 23, 42, 0)');
    gradient.addColorStop(0.35, 'rgba(15, 23, 42, 0.68)');
    gradient.addColorStop(1, 'rgba(15, 23, 42, 0.94)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, scrimTop, width, y + height - scrimTop);
    ctx.restore();

    const pad = compact ? 14 : 18;
    const badgeRadius = compact ? 17 : 20;
    drawNumberBadge(ctx, x + pad + badgeRadius, y + pad + badgeRadius, photo.number, badgeRadius, palette, {
        shadow: true,
        ringWidth: 3
    });
    if (photo.moreCount > 0) {
        drawMorePill(
            ctx,
            x + width - pad,
            y + pad,
            t('collections.storyCardMorePhotos', { count: photo.moreCount }),
            compact
        );
    }
    drawPhotoMeta(ctx, photo.meta, x, y, width, height, pad, compact);
}

function drawPhotoGrid(ctx, images, x, y, width, height, palette, moreCount = 0) {
    const gap = PHOTO_GAP;
    const radius = PHOTO_RADIUS;
    const count = images.length;
    const compact = count >= 5;
    const withMore = (photo, extra) => (extra > 0 ? { ...photo, moreCount: extra } : photo);

    if (count === 1) {
        drawPhotoTile(ctx, withMore(images[0], moreCount), x, y, width, height, radius, palette, false);
        return;
    }
    if (count === 2) {
        const cellWidth = (width - gap) / 2;
        drawPhotoTile(ctx, images[0], x, y, cellWidth, height, radius, palette, false);
        drawPhotoTile(ctx, withMore(images[1], moreCount), x + cellWidth + gap, y, cellWidth, height, radius, palette, false);
        return;
    }
    if (count === 3) {
        const rowHeight = (height - gap) / 2;
        const cellWidth = (width - gap) / 2;
        drawPhotoTile(ctx, images[0], x, y, cellWidth, rowHeight, radius, palette, false);
        drawPhotoTile(ctx, images[1], x + cellWidth + gap, y, cellWidth, rowHeight, radius, palette, false);
        drawPhotoTile(ctx, withMore(images[2], moreCount), x, y + rowHeight + gap, width, rowHeight, radius, palette, false);
        return;
    }
    if (count === 4) {
        const cellWidth = (width - gap) / 2;
        const cellHeight = (height - gap) / 2;
        drawPhotoTile(ctx, images[0], x, y, cellWidth, cellHeight, radius, palette, false);
        drawPhotoTile(ctx, images[1], x + cellWidth + gap, y, cellWidth, cellHeight, radius, palette, false);
        drawPhotoTile(ctx, images[2], x, y + cellHeight + gap, cellWidth, cellHeight, radius, palette, false);
        drawPhotoTile(ctx, withMore(images[3], moreCount), x + cellWidth + gap, y + cellHeight + gap, cellWidth, cellHeight, radius, palette, false);
        return;
    }
    const rowHeight = (height - gap * 2) / 3;
    const cellWidth = (width - gap) / 2;
    if (count === 5) {
        drawPhotoTile(ctx, images[0], x, y, cellWidth, rowHeight, radius, palette, compact);
        drawPhotoTile(ctx, images[1], x + cellWidth + gap, y, cellWidth, rowHeight, radius, palette, compact);
        drawPhotoTile(ctx, images[2], x, y + rowHeight + gap, cellWidth, rowHeight, radius, palette, compact);
        drawPhotoTile(ctx, images[3], x + cellWidth + gap, y + rowHeight + gap, cellWidth, rowHeight, radius, palette, compact);
        drawPhotoTile(ctx, withMore(images[4], moreCount), x, y + (rowHeight + gap) * 2, width, rowHeight, radius, palette, compact);
        return;
    }
    drawPhotoTile(ctx, images[0], x, y, cellWidth, rowHeight, radius, palette, compact);
    drawPhotoTile(ctx, images[1], x + cellWidth + gap, y, cellWidth, rowHeight, radius, palette, compact);
    drawPhotoTile(ctx, images[2], x, y + rowHeight + gap, cellWidth, rowHeight, radius, palette, compact);
    drawPhotoTile(ctx, images[3], x + cellWidth + gap, y + rowHeight + gap, cellWidth, rowHeight, radius, palette, compact);
    drawPhotoTile(ctx, images[4], x, y + (rowHeight + gap) * 2, cellWidth, rowHeight, radius, palette, compact);
    drawPhotoTile(ctx, withMore(images[5], moreCount), x + cellWidth + gap, y + (rowHeight + gap) * 2, cellWidth, rowHeight, radius, palette, compact);
}

function drawFallbackCard(ctx, stop, x, y, width, height, palette) {
    roundRectPath(ctx, x, y, width, height, 20);
    ctx.fillStyle = palette.panel;
    ctx.fill();
    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const pad = 18;
    const badgeRadius = 14;
    const badgeCx = x + pad + badgeRadius;
    const badgeCy = y + pad + badgeRadius;
    drawNumberBadge(ctx, badgeCx, badgeCy, stop.number, badgeRadius, palette, {
        ring: palette.background,
        ringWidth: 3
    });

    const textX = x + pad + badgeRadius * 2 + 10;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(600, 23);
    ctx.fillStyle = palette.strong;
    const address = ellipsizeLine(ctx, String(stop.address || ''), Math.max(40, x + width - pad - textX));
    ctx.fillText(address, textX, badgeCy + 8);

    const rowCenter = y + pad + badgeRadius * 2 + 16;
    const weather = weatherContentFromStop(stop);
    const hasWeatherRow = drawWeatherRow(ctx, weather, x + pad, rowCenter, width - pad * 2, {
        glyphSize: 20,
        fontSize: 19,
        accent: palette.accent,
        strongColor: palette.strong,
        mutedColor: palette.muted
    });

    const comment = String(stop.comment || '').trim();
    if (comment) {
        let rowTop = y + pad + badgeRadius * 2 + 32;
        if (!hasWeatherRow) rowTop -= 4;
        const maxLines = Math.max(1, Math.min(2, Math.floor((y + height - pad - rowTop) / 26)));
        ctx.font = font(500, 20, true);
        const maxWidth = width - pad * 2;
        const all = wrapAllLines(ctx, `“${comment}”`, maxWidth);
        const lines = all.slice(0, maxLines);
        if (all.length > maxLines) {
            lines[lines.length - 1] = ellipsizeLine(ctx, lines[lines.length - 1], maxWidth);
        }
        ctx.fillStyle = palette.text;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        lines.forEach((line, index) => {
            ctx.fillText(line, x + pad, rowTop + 20 + index * 26);
        });
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawFallbackStops(ctx, stops, x, y, width, height, palette) {
    const list = (stops || []).slice(0, MAX_PHOTOS);
    if (list.length === 0) return;
    const gap = 14;
    const rows = Math.ceil(list.length / 2);
    const fullWidth = list.length === 1;
    const cellWidth = fullWidth ? width : (width - gap) / 2;
    const cellHeight = Math.min(210, (height - gap * (rows - 1)) / rows);
    list.forEach((stop, index) => {
        const isLastOdd = index === list.length - 1 && list.length % 2 === 1 && list.length > 1;
        const col = index % 2;
        const row = Math.floor(index / 2);
        const cardWidth = isLastOdd || fullWidth ? width : cellWidth;
        const cardX = isLastOdd || fullWidth ? x : x + col * (cellWidth + gap);
        const cardY = y + row * (cellHeight + gap);
        drawFallbackCard(ctx, stop, cardX, cardY, cardWidth, cellHeight, palette);
    });
}

function clampLatitude(lat) {
    return Math.max(-85.0511, Math.min(85.0511, lat));
}

function worldX(lon, scale) {
    return ((lon + 180) / 360) * scale;
}

function worldY(lat, scale) {
    const rad = clampLatitude(lat) * Math.PI / 180;
    return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * scale;
}

/* Computes the Web-Mercator view for the map panel: zoom fitting all stops
   into the padded plot area, the tile indices covering the panel and the
   stop positions relative to the panel origin. Returns null without valid
   stop coordinates. */
function computeMapView(positions, width, height) {
    const raw = [];
    (positions || []).forEach((pos, index) => {
        const lat = Number(pos.latitude);
        const lon = Number(pos.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        raw.push({ lat: clampLatitude(lat), lon, index: index + 1 });
    });
    if (raw.length === 0) return null;

    const usableWidth = width - MAP_SIDE_PAD * 2;
    const usableHeight = Math.max(20, height - MAP_TOP_PAD - MAP_BOTTOM_PAD);
    let zoom = 14;
    if (raw.length > 1) {
        const minLon = Math.min(...raw.map(p => p.lon));
        const maxLon = Math.max(...raw.map(p => p.lon));
        const minLat = Math.min(...raw.map(p => p.lat));
        const maxLat = Math.max(...raw.map(p => p.lat));
        zoom = 0;
        for (let z = MAX_MAP_ZOOM; z >= 0; z--) {
            const scale = TILE_SIZE * Math.pow(2, z);
            const spanX = Math.abs(worldX(maxLon, scale) - worldX(minLon, scale));
            const spanY = Math.abs(worldY(minLat, scale) - worldY(maxLat, scale));
            if (spanX <= usableWidth && spanY <= usableHeight) {
                zoom = z;
                break;
            }
        }
    }

    const scale = TILE_SIZE * Math.pow(2, zoom);
    const projected = raw.map(p => ({
        x: worldX(p.lon, scale),
        y: worldY(p.lat, scale),
        index: p.index
    }));
    const xs = projected.map(p => p.x);
    const ys = projected.map(p => p.y);
    const centerWorldX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const centerWorldY = (Math.min(...ys) + Math.max(...ys)) / 2;
    const plotCenterX = width / 2;
    const plotCenterY = MAP_TOP_PAD + usableHeight / 2;
    const worldLeft = centerWorldX - width / 2;
    const worldTop = centerWorldY - height / 2;
    const points = projected.map(p => ({
        x: plotCenterX + (p.x - centerWorldX),
        y: plotCenterY + (p.y - centerWorldY),
        index: p.index
    }));

    const tileCount = Math.pow(2, zoom);
    const minTileX = Math.floor(worldLeft / TILE_SIZE);
    const maxTileX = Math.floor((worldLeft + width - 1) / TILE_SIZE);
    const minTileY = Math.floor(worldTop / TILE_SIZE);
    const maxTileY = Math.floor((worldTop + height - 1) / TILE_SIZE);
    const tiles = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
        for (let ty = minTileY; ty <= maxTileY; ty++) {
            if (ty < 0 || ty >= tileCount) continue;
            const wrappedX = ((tx % tileCount) + tileCount) % tileCount;
            tiles.push({ x: tx, y: ty, zoom, urlX: wrappedX });
        }
    }
    return { zoom, worldLeft, worldTop, tiles, points };
}

function loadTileImage(tile) {
    const url = `https://tile.openstreetmap.org/${tile.zoom}/${tile.urlX}/${tile.y}.png`;
    if (tileCache.has(url)) return tileCache.get(url);
    const promise = new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'strict-origin-when-cross-origin';
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish(null), TILE_LOAD_TIMEOUT_MS);
        img.onload = () => finish(img);
        img.onerror = () => finish(null);
        img.src = url;
    });
    promise.then(img => {
        if (!img) tileCache.delete(url);
    });
    tileCache.set(url, promise);
    return promise;
}

function loadMapTiles(mapView) {
    if (!mapView || mapView.tiles.length === 0) return Promise.resolve([]);
    return Promise.all(mapView.tiles.map(tile => loadTileImage(tile).then(img => ({ ...tile, img }))))
        .then(loaded => loaded.every(tile => Boolean(tile.img)) ? loaded : [])
        .catch(() => []);
}

function drawPill(ctx, x, y, width, height, palette, alpha = 0.92) {
    ctx.save();
    ctx.globalAlpha = alpha;
    roundRectPath(ctx, x, y, width, height, height / 2);
    ctx.fillStyle = palette.panel;
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, x, y, width, height, height / 2);
    ctx.stroke();
}

function drawDottedArc(ctx, from, to, palette, radius) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 6) return;
    const offset = Math.min(48, Math.max(12, distance * 0.14));
    const normalX = -dy / distance;
    const normalY = dx / distance;
    const controlX = (from.x + to.x) / 2 + normalX * offset;
    const controlY = (from.y + to.y) / 2 + normalY * offset;
    const steps = Math.max(4, Math.round((distance + offset) / 17));
    for (let pass = 0; pass < 2; pass++) {
        ctx.fillStyle = pass === 0 ? palette.arcHalo : palette.arc;
        const r = pass === 0 ? radius + 2.8 : radius;
        for (let i = 1; i < steps; i++) {
            const t = i / steps;
            const mx = (1 - t) * (1 - t) * from.x + 2 * (1 - t) * t * controlX + t * t * to.x;
            const my = (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * controlY + t * t * to.y;
            ctx.beginPath();
            ctx.arc(mx, my, r, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawStopMap(ctx, mapView, tiles, x, y, width, height, palette) {
    roundRectPath(ctx, x, y, width, height, MAP_RADIUS);
    ctx.fillStyle = palette.panel;
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, x, y, width, height, MAP_RADIUS);
    ctx.clip();

    // Fallback paper-map grid (also visible if tiles are unavailable).
    ctx.fillStyle = palette.grid;
    for (let gx = x + 30; gx < x + width; gx += 38) {
        for (let gy = y + 30; gy < y + height; gy += 38) {
            ctx.beginPath();
            ctx.arc(gx, gy, 1.3, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    const hasTiles = Boolean(tiles && tiles.length);
    if (hasTiles) {
        tiles.forEach(tile => {
            const tx = x + tile.x * TILE_SIZE - mapView.worldLeft;
            const ty = y + tile.y * TILE_SIZE - mapView.worldTop;
            ctx.drawImage(tile.img, tx, ty, TILE_SIZE, TILE_SIZE);
        });
        ctx.fillStyle = palette.mapOverlay;
        ctx.fillRect(x, y, width, height);
    }

    const points = mapView
        ? mapView.points.map(p => ({ x: x + p.x, y: y + p.y, index: p.index }))
        : [];
    const count = points.length;
    const showArcs = count > 1 && count <= 24;
    if (showArcs) {
        for (let i = 0; i + 1 < count; i++) {
            drawDottedArc(ctx, points[i], points[i + 1], palette, count > 12 ? 2.1 : 2.6);
        }
    }

    const radius = count > 16 ? 14 : count > 10 ? 16 : 19;
    points.forEach(p => {
        drawNumberBadge(ctx, p.x, p.y, p.index, radius, palette, { ring: palette.background, ringWidth: 3 });
    });
    ctx.textBaseline = 'middle';

    if (hasTiles) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(500, 14);
        const attribution = '© OpenStreetMap contributors';
        const textWidth = ctx.measureText(attribution).width;
        const pillWidth = textWidth + 22;
        const pillHeight = 28;
        const attrX = x + width - 14 - pillWidth;
        const attrY = y + height - 14 - pillHeight;
        drawPill(ctx, attrX, attrY, pillWidth, pillHeight, palette, 0.88);
        ctx.fillStyle = palette.muted;
        ctx.fillText(attribution, attrX + 11, attrY + pillHeight / 2 + 1);
    }

    ctx.restore();
    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, width, height, MAP_RADIUS);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawStoryCard(canvas, data, images, mapView, tiles, theme, totalPhotos = 0) {
    const palette = PALETTES[theme] || PALETTES.light;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    // Header: brand, headline (max 2 lines), date + minimal stats line.
    drawBrand(ctx, MARGIN, 86, palette, 28);
    const titleTop = 150;
    const title = fitTitle(ctx, data.collectionName || t('nav.collections'), CONTENT_WIDTH, 2, 68, 40);
    ctx.font = font(700, title.size);
    ctx.fillStyle = palette.strong;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let titleY = titleTop;
    const titleLineHeight = Math.round(title.size * 1.1);
    title.lines.forEach(line => {
        ctx.fillText(line, MARGIN, titleY);
        titleY += titleLineHeight;
    });
    const metaY = titleY - titleLineHeight + 40;

    const statsParts = [
        `${data.stats?.stops ?? 0} ${t('collections.stopsLabel')}`,
        `${data.stats?.days ?? 0} ${t('collections.days')}`,
        String(data.stats?.distance || '0 m')
    ];
    const statsText = statsParts.join(' · ');
    ctx.font = font(600, 21);
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'right';
    ctx.fillText(statsText, CARD_WIDTH - MARGIN, metaY);
    const statsWidth = ctx.measureText(statsText).width;

    ctx.textAlign = 'left';
    ctx.font = font(600, 26);
    ctx.fillStyle = palette.muted;
    if (data.dateRange) {
        const dateMax = Math.max(120, CONTENT_WIDTH - statsWidth - 28);
        ctx.fillText(ellipsizeLine(ctx, data.dateRange, dateMax), MARGIN, metaY);
    }

    const contentTop = metaY + 30;
    const contentBottom = CARD_HEIGHT - MARGIN;
    const contentHeight = contentBottom - contentTop;
    const gap = 16;

    if (images.length > 0) {
        const compactMap = images.length >= 5;
        const mapHeight = compactMap ? MAP_HEIGHT_COMPACT : MAP_HEIGHT;
        const gridHeight = Math.max(200, contentHeight - mapHeight - gap);
        const hiddenPhotos = Math.max(0, totalPhotos - images.length);
        drawPhotoGrid(ctx, images, MARGIN, contentTop, CONTENT_WIDTH, gridHeight, palette, hiddenPhotos);
        drawStopMap(ctx, mapView, tiles, MARGIN, contentTop + gridHeight + gap, CONTENT_WIDTH, mapHeight, palette);
    } else {
        drawStopMap(ctx, mapView, tiles, MARGIN, contentTop, CONTENT_WIDTH, MAP_HEIGHT_FALLBACK, palette);
        const cardsTop = contentTop + MAP_HEIGHT_FALLBACK + gap;
        const cardsHeight = contentBottom - cardsTop;
        drawFallbackStops(ctx, data.stops || [], MARGIN, cardsTop, CONTENT_WIDTH, cardsHeight, palette);
    }

    // Minimal footer mark in the bottom margin.
    ctx.font = font(500, 16);
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(t('collections.storyCardFooter'), CARD_WIDTH - MARGIN, CARD_HEIGHT - 22);
    ctx.textAlign = 'left';
}

function blobToImage(blob) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => resolve({ img, url });
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('image'));
        };
        img.src = url;
    });
}

function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('blob')), 'image/png');
    });
}

function safeFileName(name) {
    const base = String(name || 'collection')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase();
    return `${base || 'collection'}-story-card.png`;
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openCollectionStoryCard(data) {
    const dialog = document.createElement('dialog');
    dialog.className = 'story-card-dialog';
    const requestedTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    let theme = requestedTheme;
    let images = [];
    let tiles = [];
    let mapView = null;
    let totalPhotos = 0;
    let objectUrls = [];
    let blob = null;
    let loading = true;

    dialog.innerHTML = `
        <div class="story-card-panel">
            <div class="story-card-header">
                <h2 class="story-card-title">${escapeHtml(t('collections.storyCardTitle'))}</h2>
                <button type="button" class="story-card-close" aria-label="${escapeHtml(t('releaseNotes.closeLabel'))}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                    </svg>
                </button>
            </div>
            <div class="story-card-body">
                <p class="story-card-loading">${escapeHtml(t('collections.loading'))}</p>
                <canvas class="story-card-canvas hidden" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" aria-label="${escapeHtml(data.collectionName || '')}"></canvas>
                <p class="story-card-error hidden" role="alert">${escapeHtml(t('collections.storyCardFailed'))}</p>
                <div class="story-card-theme hidden" role="group" aria-label="${escapeHtml(t('label.appearance'))}">
                    <button type="button" class="story-card-theme-btn" data-theme="light">${escapeHtml(t('settings.themeLight'))}</button>
                    <button type="button" class="story-card-theme-btn" data-theme="dark">${escapeHtml(t('settings.themeDark'))}</button>
                </div>
                <p class="story-card-hint">${escapeHtml(t('collections.storyCardHint'))}</p>
            </div>
            <div class="story-card-actions hidden">
                <button type="button" class="collection-dialog-cancel story-card-save">${escapeHtml(t('collections.storyCardSave'))}</button>
                <button type="button" class="collection-dialog-submit story-card-share">${escapeHtml(t('collections.storyCardShare'))}</button>
            </div>
        </div>`;

    const canvas = dialog.querySelector('.story-card-canvas');
    const loadingEl = dialog.querySelector('.story-card-loading');
    const errorEl = dialog.querySelector('.story-card-error');
    const themeRow = dialog.querySelector('.story-card-theme');
    const actionsEl = dialog.querySelector('.story-card-actions');
    const saveBtn = dialog.querySelector('.story-card-save');
    const shareBtn = dialog.querySelector('.story-card-share');

    const close = () => dialog.close();
    dialog.querySelector('.story-card-close').addEventListener('click', close);
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) close();
    });
    dialog.addEventListener('close', () => {
        objectUrls.forEach(url => URL.revokeObjectURL(url));
        objectUrls = [];
        dialog.remove();
    });

    const updateThemeButtons = () => {
        themeRow.querySelectorAll('.story-card-theme-btn').forEach(btn => {
            const active = btn.dataset.theme === theme;
            btn.classList.toggle('story-card-theme-btn--active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
    };

    const redraw = () => {
        drawStoryCard(canvas, data, images, mapView, tiles, theme, totalPhotos);
        blob = null;
        updateThemeButtons();
    };

    themeRow.querySelectorAll('.story-card-theme-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (loading || theme === btn.dataset.theme) return;
            theme = btn.dataset.theme;
            redraw();
        });
    });

    const ensureBlob = async () => {
        if (!blob) blob = await canvasToBlob(canvas);
        return blob;
    };

    saveBtn.addEventListener('click', () => {
        ensureBlob()
            .then(imageBlob => downloadBlob(imageBlob, safeFileName(data.collectionName)))
            .catch(() => {});
    });

    shareBtn.addEventListener('click', async () => {
        try {
            const imageBlob = await ensureBlob();
            const filename = safeFileName(data.collectionName);
            const file = new File([imageBlob], filename, { type: 'image/png' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({ files: [file], title: data.collectionName || t('nav.collections') });
                    return;
                } catch (error) {
                    if (error && error.name === 'AbortError') return;
                }
            }
            downloadBlob(imageBlob, filename);
        } catch (error) {
            console.warn('Could not share story card:', error);
        }
    });

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    updateThemeButtons();

    const stopsByNumber = new Map((data.stops || []).map(stop => [stop.number, stop]));
    const photoCandidates = [];
    (data.positions || []).forEach((pos, index) => {
        if (pos && pos.photoKey) {
            const number = index + 1;
            photoCandidates.push({
                pos,
                number,
                meta: stopsByNumber.get(number) || {
                    number,
                    address: t('common.unknownLocation'),
                    comment: '',
                    weatherCode: null,
                    temperature: null,
                    elevation: null
                }
            });
        }
    });
    totalPhotos = photoCandidates.length;
    const photoPositions = photoCandidates.slice(0, MAX_PHOTOS);
    const tasks = photoPositions.map(({ pos, number, meta }, index) =>
        apiFetchPhoto(data.userId, pos.id, { thumb: index > 0 })
            .then(photoBlob => blobToImage(photoBlob))
            .then(({ img, url }) => {
                objectUrls.push(url);
                return { img, number, meta };
            })
            .catch(() => null));

    Promise.all(tasks)
        .then(loaded => {
            images = loaded.filter(Boolean).slice(0, MAX_PHOTOS);
            const mapHeight = images.length === 0
                ? MAP_HEIGHT_FALLBACK
                : (images.length >= 5 ? MAP_HEIGHT_COMPACT : MAP_HEIGHT);
            mapView = computeMapView(data.positions || [], CONTENT_WIDTH, mapHeight);
            return loadMapTiles(mapView).then(loadedTiles => {
                tiles = loadedTiles || [];
                loading = false;
                loadingEl.classList.add('hidden');
                canvas.classList.remove('hidden');
                themeRow.classList.remove('hidden');
                actionsEl.classList.remove('hidden');
                redraw();
            });
        })
        .catch(error => {
            console.warn('Could not create collection story card:', error);
            loading = false;
            loadingEl.classList.add('hidden');
            errorEl.classList.remove('hidden');
        });
}
