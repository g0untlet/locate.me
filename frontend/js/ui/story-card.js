/* ==========================================================================
   locate.me – Collection Story Card (R5)
   Generates a 1080×1920 keepsake poster of a collection entirely on the
   device (Canvas; photos are fetched through the existing authenticated photo
   endpoint and never uploaded). The card uses a restrained editorial layout:
   title/date, photo collage with stop-number badges, OpenStreetMap tile map
   with numbered stops and dotted order arcs, stats, highlights and location-
   bound Field Notes / Weather Moments (up to 8, dense layout for 5+) plus
   "+N more" photo/stop indicators — localized in EN/DE/ES/FR with light and
   dark palettes.
   ========================================================================== */
import { t } from '../i18n.js';
import { apiFetchPhoto } from '../api.js';
import { escapeHtml, getWeatherText } from '../utils.js';

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1920;
const MARGIN = 72;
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

const MAP_HEIGHT = 460;
const MAP_HEIGHT_DENSE = 320;
const MAP_TOP_PAD = 82;
const MAP_BOTTOM_PAD = 84;
const MAP_SIDE_PAD = 76;
const TILE_SIZE = 256;
const MAX_MAP_ZOOM = 15;
const TILE_LOAD_TIMEOUT_MS = 4500;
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

function fitTitle(ctx, text, maxWidth, maxLines) {
    let size = 78;
    while (size >= 46) {
        ctx.font = font(700, size);
        const lines = wrapAllLines(ctx, text, maxWidth);
        if (lines.length <= maxLines) {
            return { size, lines };
        }
        size -= 4;
    }
    ctx.font = font(700, 46);
    const all = wrapAllLines(ctx, text, maxWidth);
    const lines = all.slice(0, maxLines);
    if (all.length > maxLines) {
        lines[lines.length - 1] = ellipsizeLine(ctx, lines[lines.length - 1], maxWidth);
    }
    return { size: 46, lines };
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

function drawCoverImage(ctx, photo, x, y, width, height, radius, palette) {
    const img = photo.img;
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (!iw || !ih) return;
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
        sy = (ih - sh) / 2;
    }
    ctx.save();
    roundRectPath(ctx, x, y, width, height, radius);
    ctx.clip();
    ctx.drawImage(img, sx, sy, sw, sh, x, y, width, height);
    ctx.restore();

    const badgeRadius = Math.max(15, Math.min(22, Math.min(width, height) * 0.075));
    const inset = 14;
    drawNumberBadge(
        ctx,
        x + inset + badgeRadius,
        y + height - inset - badgeRadius,
        photo.number,
        badgeRadius,
        palette,
        { shadow: true, ringWidth: 3 }
    );

    if (photo.moreCount > 0) {
        const label = t('collections.storyCardMorePhotos', { count: photo.moreCount });
        ctx.save();
        ctx.font = font(600, Math.max(14, Math.min(18, Math.round(Math.min(width, height) * 0.042))));
        const textWidth = ctx.measureText(label).width;
        const pillHeight = Math.max(28, Math.min(34, Math.round(height * 0.085)));
        const pillWidth = textWidth + 24;
        const pillX = x + width - inset - pillWidth;
        const pillY = y + height - inset - pillHeight;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
        ctx.shadowBlur = 9;
        ctx.shadowOffsetY = 2;
        roundRectPath(ctx, pillX, pillY, pillWidth, pillHeight, pillHeight / 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fill();
        ctx.restore();
        ctx.font = font(600, Math.max(14, Math.min(18, Math.round(Math.min(width, height) * 0.042))));
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + pillWidth / 2, pillY + pillHeight / 2 + 1);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawPhotoGrid(ctx, images, x, y, width, height, palette, moreCount = 0) {
    const gap = 12;
    const radius = 26;
    const count = images.length;
    const withMore = (photo, extra) => (extra > 0 ? { ...photo, moreCount: extra } : photo);
    if (count === 1) {
        drawCoverImage(ctx, withMore(images[0], moreCount), x, y, width, height, radius, palette);
        return;
    }
    if (count === 2) {
        const cellWidth = (width - gap) / 2;
        drawCoverImage(ctx, images[0], x, y, cellWidth, height, radius, palette);
        drawCoverImage(ctx, withMore(images[1], moreCount), x + cellWidth + gap, y, cellWidth, height, radius, palette);
        return;
    }
    if (count === 3) {
        const leftWidth = Math.round((width - gap) * 0.62);
        const rightWidth = width - gap - leftWidth;
        const rightHeight = (height - gap) / 2;
        drawCoverImage(ctx, images[0], x, y, leftWidth, height, radius, palette);
        drawCoverImage(ctx, images[1], x + leftWidth + gap, y, rightWidth, rightHeight, radius, palette);
        drawCoverImage(ctx, withMore(images[2], moreCount), x + leftWidth + gap, y + rightHeight + gap, rightWidth, rightHeight, radius, palette);
        return;
    }
    const cellWidth = (width - gap) / 2;
    const cellHeight = (height - gap) / 2;
    drawCoverImage(ctx, images[0], x, y, cellWidth, cellHeight, radius, palette);
    drawCoverImage(ctx, images[1], x + cellWidth + gap, y, cellWidth, cellHeight, radius, palette);
    drawCoverImage(ctx, images[2], x, y + cellHeight + gap, cellWidth, cellHeight, radius, palette);
    drawCoverImage(ctx, withMore(images[3], moreCount), x + cellWidth + gap, y + cellHeight + gap, cellWidth, cellHeight, radius, palette);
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
    const usableHeight = height - MAP_TOP_PAD - MAP_BOTTOM_PAD;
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
    const offset = Math.min(72, Math.max(16, distance * 0.16));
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
    roundRectPath(ctx, x, y, width, height, 28);
    ctx.fillStyle = palette.panel;
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, x, y, width, height, 28);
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

    const radius = count > 16 ? 15 : count > 10 ? 18 : 21;
    points.forEach(p => {
        drawNumberBadge(ctx, p.x, p.y, p.index, radius, palette, { ring: palette.background, ringWidth: 3.5 });
    });
    ctx.textBaseline = 'middle';

    // Panel label, stop-order legend and OSM attribution (when tiles loaded).
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font(600, 16);
    const routeLabel = t('collections.storyCardRoute').toLocaleUpperCase();
    const routeWidth = ctx.measureText(routeLabel).width;
    drawPill(ctx, x + 22, y + 18, routeWidth + 26, 32, palette);
    ctx.fillStyle = palette.muted;
    ctx.fillText(routeLabel, x + 35, y + 35);

    if (showArcs) {
        ctx.font = font(500, 16);
        const legendText = t('collections.storyCardOrder');
        const textWidth = ctx.measureText(legendText).width;
        const legendWidth = 14 + 26 + 8 + textWidth + 14;
        const legendX = x + 22;
        const legendY = y + height - 18 - 32;
        drawPill(ctx, legendX, legendY, legendWidth, 32, palette);
        ctx.fillStyle = palette.arcHalo;
        for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.arc(legendX + 17 + i * 8, legendY + 16, 4.2, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = palette.arc;
        for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.arc(legendX + 17 + i * 8, legendY + 16, 2.4, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = palette.muted;
        ctx.fillText(legendText, legendX + 48, legendY + 17);
    }

    if (hasTiles) {
        ctx.font = font(500, 13);
        const attribution = '© OpenStreetMap contributors';
        const attrWidth = ctx.measureText(attribution).width;
        const pillWidth = attrWidth + 20;
        const attrX = x + width - 18 - pillWidth;
        const attrY = y + height - 16 - 26;
        drawPill(ctx, attrX, attrY, pillWidth, 26, palette, 0.88);
        ctx.fillStyle = palette.muted;
        ctx.fillText(attribution, attrX + 10, attrY + 14);
    }

    ctx.restore();
    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, width, height, 28);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawStats(ctx, stats, x, y, width, palette, height = 104) {
    const items = [
        [t('collections.days'), String(stats.days ?? 0)],
        [t('collections.stopsLabel'), String(stats.stops ?? 0)],
        [t('collections.distance'), String(stats.distance || '0 m')],
        [t('collections.cities'), String(stats.cities ?? 0)],
        [t('collections.countries'), String(stats.countries ?? 0)]
    ];
    const compact = height < 100;
    const labelY = compact ? 28 : 34;
    const valueY = compact ? 68 : 80;
    const dividerPad = compact ? 16 : 24;
    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + width, y);
    ctx.moveTo(x, y + height);
    ctx.lineTo(x + width, y + height);
    ctx.stroke();

    const colWidth = width / items.length;
    items.forEach(([label, value], index) => {
        const cx = x + colWidth * index + colWidth / 2;
        if (index > 0) {
            ctx.strokeStyle = palette.panelBorder;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x + colWidth * index, y + dividerPad);
            ctx.lineTo(x + colWidth * index, y + height - dividerPad);
            ctx.stroke();
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(600, 17);
        ctx.fillStyle = palette.muted;
        ctx.fillText(String(label).toLocaleUpperCase(), cx, y + labelY);
        let valueSize = compact ? 30 : 34;
        ctx.font = font(700, valueSize);
        while (valueSize > 22 && ctx.measureText(value).width > colWidth - 18) {
            valueSize -= 2;
            ctx.font = font(700, valueSize);
        }
        ctx.fillStyle = palette.strong;
        ctx.fillText(value, cx, y + valueY);
    });
    ctx.textAlign = 'left';
}

function drawHighlights(ctx, highlights, x, y, width, palette, height = 78) {
    if (!highlights || highlights.length === 0) return 0;
    const gap = 14;
    const compact = height < 74;
    const itemWidth = (width - gap * (highlights.length - 1)) / highlights.length;
    highlights.forEach((item, index) => {
        const ix = x + index * (itemWidth + gap);
        roundRectPath(ctx, ix, y, itemWidth, height, 18);
        ctx.fillStyle = palette.panel;
        ctx.fill();
        ctx.strokeStyle = palette.panelBorder;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(600, 16);
        ctx.fillStyle = palette.muted;
        ctx.fillText(String(item.label || '').toLocaleUpperCase(), ix + 20, y + (compact ? 25 : 30));
        ctx.font = font(700, compact ? 25 : 29);
        ctx.fillStyle = palette.strong;
        ctx.fillText(String(item.value || ''), ix + 20, y + (compact ? 53 : 62));
    });
    ctx.textAlign = 'left';
    return height;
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
    } else if ((code >= 80 && code <= 82)) {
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

function noteWeatherContent(note) {
    const code = (note.weatherCode !== undefined && note.weatherCode !== null) ? parseInt(note.weatherCode, 10) : NaN;
    const validCode = Number.isFinite(code) ? code : null;
    let condition = '';
    if (validCode !== null) {
        const text = getWeatherText(validCode);
        if (text !== t('weather.unknown')) condition = text;
    }
    const tempValue = parseFloat(note.temperature);
    const temperature = Number.isFinite(tempValue) ? `${Math.round(tempValue)} °C` : '';
    const elevationValue = parseFloat(note.elevation);
    let altitude = '';
    if (Number.isFinite(elevationValue)) {
        const meters = Math.round(elevationValue);
        altitude = meters < 0
            ? t('moment.belowSea', { value: Math.abs(meters) })
            : t('moment.aboveSea', { value: meters });
    }
    return { weatherCode: validCode, condition, temperature, altitude };
}

function fieldNoteMetrics(width, dense = false) {
    if (dense) {
        const padX = 12;
        const badgeRadius = 10;
        const headerCenterY = 10 + badgeRadius;
        const contentTop = 10 + badgeRadius * 2 + 6;
        return {
            wide: false,
            dense: true,
            padX,
            badgeRadius,
            headerCenterY,
            textX: padX + badgeRadius * 2 + 8,
            contentTop,
            bottomPad: 4,
            addressSize: 16,
            dateSize: 13,
            addressBaseline: headerCenterY - 2,
            dateBaseline: headerCenterY + badgeRadius + 3,
            commentSize: 18,
            commentLineHeight: 20,
            weatherGlyph: 20,
            weatherRowHeight: 23,
            altitudeGlyph: 20,
            altitudeRowHeight: 21,
            weatherTempSize: 20,
            weatherConditionSize: 16,
            altitudeSize: 16
        };
    }
    const wide = width >= 700;
    const padX = wide ? 20 : 14;
    const badgeRadius = wide ? 14 : 12;
    const headerCenterY = 12 + badgeRadius;
    const textX = padX + badgeRadius * 2 + 10;
    const contentTop = wide ? 12 + badgeRadius * 2 + 8 : 12 + badgeRadius * 2 + 10;
    return {
        wide,
        padX,
        badgeRadius,
        headerCenterY,
        textX,
        contentTop,
        bottomPad: 6,
        addressSize: wide ? 22 : 18,
        dateSize: wide ? 15 : 14,
        addressBaseline: headerCenterY - 2,
        dateBaseline: headerCenterY + badgeRadius + 3,
        commentSize: wide ? 24 : 20,
        commentLineHeight: wide ? 27 : 24,
        weatherGlyph: wide ? 27 : 24,
        weatherRowHeight: wide ? 28 : 28,
        altitudeGlyph: wide ? 24 : 22,
        altitudeRowHeight: wide ? 24 : 24,
        weatherTempSize: wide ? 23 : 21,
        weatherConditionSize: wide ? 19 : 17,
        altitudeSize: wide ? 19 : 18
    };
}

function drawFieldNoteHeader(ctx, note, x, y, width, palette, m) {
    drawNumberBadge(ctx, x + m.padX + m.badgeRadius, y + m.headerCenterY, note.number,
        m.badgeRadius, palette, { ring: palette.background, ringWidth: 3 });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(600, m.addressSize);
    ctx.fillStyle = palette.strong;
    const addressMax = width - m.textX - m.padX;
    const address = ellipsizeLine(ctx, String(note.address || ''), addressMax);
    ctx.fillText(address, x + m.textX, y + m.addressBaseline);
    ctx.font = font(500, m.dateSize);
    ctx.fillStyle = palette.muted;
    const date = ellipsizeLine(ctx, String(note.dateLabel || ''), addressMax);
    ctx.fillText(date, x + m.textX, y + m.dateBaseline);
}

function measureFieldNote(note, ctx, width, dense = false) {
    if (!note) return null;
    const m = fieldNoteMetrics(width, dense);
    const weather = noteWeatherContent(note);
    const hasWeatherRow = Boolean(weather.temperature || weather.condition);
    const hasAltitudeRow = Boolean(weather.altitude);
    const weatherHeight = (hasWeatherRow ? m.weatherRowHeight : 0)
        + (hasAltitudeRow ? m.altitudeRowHeight : 0);
    if (note.kind === 'comment') {
        ctx.font = font(500, m.commentSize, true);
        const maxWidth = width - m.padX * 2;
        const all = wrapAllLines(ctx, `“${String(note.text || '').trim()}”`, maxWidth);
        const lines = all.slice(0, 2);
        if (all.length > 2) lines[1] = ellipsizeLine(ctx, lines[1], maxWidth);
        const lineCount = Math.max(1, lines.length);
        const bodyTop = m.contentTop + lineCount * m.commentLineHeight;
        const rowGap = weatherHeight > 0 ? 2 : 0;
        const height = bodyTop + rowGap + weatherHeight + m.bottomPad;
        return {
            kind: 'comment', lines, height, metrics: m,
            ...weather, hasWeatherRow, hasAltitudeRow
        };
    }
    const height = m.contentTop + weatherHeight + m.bottomPad;
    return {
        kind: 'weather', ...weather, hasWeatherRow, hasAltitudeRow,
        height, metrics: m
    };
}

function drawFieldNoteCard(ctx, note, measured, x, y, width, palette) {
    const m = measured.metrics;
    roundRectPath(ctx, x, y, width, measured.height, 18);
    ctx.fillStyle = palette.panel;
    ctx.fill();
    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    drawFieldNoteHeader(ctx, note, x, y, width, palette, m);

    let rowTop = y + m.contentTop;
    if (measured.kind === 'comment') {
        ctx.font = font(500, m.commentSize, true);
        ctx.fillStyle = palette.text;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const firstBaseline = y + m.contentTop + m.commentLineHeight - 3;
        measured.lines.forEach((line, index) => {
            ctx.fillText(line, x + m.padX, firstBaseline + index * m.commentLineHeight);
        });
        rowTop = y + m.contentTop + Math.max(1, measured.lines.length) * m.commentLineHeight;
        if (measured.hasWeatherRow || measured.hasAltitudeRow) rowTop += 2;
    }

    if (measured.hasWeatherRow) {
        const centerY = rowTop + m.weatherRowHeight / 2;
        let textX = x + m.padX;
        if (measured.weatherCode !== null) {
            drawWeatherGlyph(ctx, measured.weatherCode, x + m.padX + m.weatherGlyph / 2,
                centerY, m.weatherGlyph, palette);
            textX = x + m.padX + m.weatherGlyph + 10;
        }
        let cursorX = textX;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        if (measured.temperature) {
            ctx.font = font(700, m.weatherTempSize);
            ctx.fillStyle = palette.strong;
            ctx.fillText(measured.temperature, cursorX, centerY + 1);
            cursorX += ctx.measureText(measured.temperature).width + 7;
        }
        if (measured.condition) {
            ctx.font = font(500, m.weatherConditionSize);
            ctx.fillStyle = palette.muted;
            const remaining = Math.max(20, x + width - m.padX - cursorX);
            const condition = ellipsizeLine(ctx, measured.condition, remaining);
            ctx.fillText(condition, cursorX, centerY + 1);
        }
        rowTop += m.weatherRowHeight;
    }
    if (measured.hasAltitudeRow) {
        const centerY = rowTop + m.altitudeRowHeight / 2;
        drawMountainGlyph(ctx, x + m.padX + m.altitudeGlyph / 2, centerY, m.altitudeGlyph, palette);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(500, m.altitudeSize);
        ctx.fillStyle = palette.muted;
        const altitudeMax = width - (m.padX * 2 + m.altitudeGlyph + 10);
        const altitude = ellipsizeLine(ctx, measured.altitude, altitudeMax);
        ctx.fillText(altitude, x + m.padX + m.altitudeGlyph + 10, centerY + 1);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function drawFieldNotes(ctx, notes, x, y, width, palette, footerTop, omittedStops = 0) {
    if (!notes || notes.length === 0) return 0;
    const limited = notes.slice(0, 8);
    const dense = limited.length >= 5;
    const kinds = new Set(limited.map(note => note.kind));
    const labelKey = kinds.size > 1
        ? 'collections.storyCardMoments'
        : (kinds.has('comment') ? 'collections.storyCardNote' : 'collections.storyCardWeather');
    const label = t(labelKey).toLocaleUpperCase();
    const columns = limited.length === 1 ? 1 : 2;
    const colGap = dense ? 12 : 14;
    const rowGap = dense ? 10 : 12;
    const headerHeight = 24;
    const gridWidth = (width - colGap) / 2;

    const rows = [];
    let index = 0;
    while (index < limited.length) {
        const remaining = limited.length - index;
        const rowCount = columns === 1 ? 1 : (remaining === 1 ? 1 : 2);
        const noteSlice = limited.slice(index, index + rowCount);
        const cardWidth = rowCount === 1 ? width : gridWidth;
        const items = noteSlice.map(note => ({
            note,
            measured: measureFieldNote(note, ctx, cardWidth, dense),
            width: cardWidth
        })).filter(item => Boolean(item.measured));
        if (items.length > 0) {
            const rowHeight = Math.max(...items.map(item => item.measured.height));
            rows.push({ items, rowHeight });
        }
        index += rowCount;
    }
    if (rows.length === 0) return 0;

    const firstTop = y + headerHeight;
    if (firstTop + rows[0].rowHeight > footerTop - 16) return 0;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(600, 15);
    ctx.fillStyle = palette.muted;
    ctx.fillText(label, x, y + 15);

    let cursorY = firstTop;
    let drawnNotes = 0;
    const drawHeaderCue = (count) => {
        if (count <= 0) return;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(600, 14);
        ctx.fillStyle = palette.muted;
        ctx.fillText(t('collections.storyCardMoreStops', { count }), x + width, y + 15);
        ctx.textAlign = 'left';
    };

    for (const row of rows) {
        if (cursorY + row.rowHeight > footerTop - 16) break;
        row.items.forEach((item, col) => {
            const cardX = x + col * (gridWidth + colGap);
            drawFieldNoteCard(ctx, item.note, item.measured, cardX, cursorY, item.width, palette);
            drawnNotes++;
        });
        cursorY += row.rowHeight + rowGap;
    }
    if (drawnNotes === 0) return 0;
    const hiddenNotes = Math.max(0, notes.length - drawnNotes) + omittedStops;
    drawHeaderCue(hiddenNotes);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    return cursorY - rowGap - y;
}

function drawStoryCard(canvas, data, images, mapView, tiles, theme) {
    const palette = PALETTES[theme] || PALETTES.light;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    let y = 94;
    drawBrand(ctx, MARGIN, y, palette, 34);

    const titleTop = 182;
    const title = fitTitle(ctx, data.collectionName || t('nav.collections'), CONTENT_WIDTH, 3);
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
    y = titleY - Math.round(titleLineHeight * 0.72);

    if (data.dateRange) {
        ctx.font = font(600, 27);
        ctx.fillStyle = palette.muted;
        ctx.fillText(data.dateRange, MARGIN, y + 28);
        y += 62;
    } else {
        y += 8;
    }

    const dense = ((data.notes && data.notes.length) || 0) >= 5;
    const mapHeight = dense ? MAP_HEIGHT_DENSE : MAP_HEIGHT;
    if (images.length > 0) {
        const photoHeight = dense ? 280 : 410;
        const totalPhotos = (data.positions || []).filter(pos => pos && pos.photoKey).length;
        const hiddenPhotos = Math.max(0, totalPhotos - images.length);
        drawPhotoGrid(ctx, images, MARGIN, y + 10, CONTENT_WIDTH, photoHeight, palette, hiddenPhotos);
        y += photoHeight + (dense ? 26 : 32);
    } else {
        y += 20;
    }

    drawStopMap(ctx, mapView, tiles, MARGIN, y, CONTENT_WIDTH, mapHeight, palette);
    y += mapHeight + (dense ? 22 : 30);

    const statsHeight = dense ? 80 : 104;
    drawStats(ctx, data.stats || {}, MARGIN, y, CONTENT_WIDTH, palette, statsHeight);
    y += statsHeight + (dense ? 18 : 24);

    const highlightHeight = drawHighlights(ctx, data.highlights, MARGIN, y, CONTENT_WIDTH, palette, dense ? 62 : 78);
    if (highlightHeight) y += highlightHeight + (dense ? 14 : 20);

    const footerTop = CARD_HEIGHT - 118;
    if (data.notes && data.notes.length > 0) {
        y += drawFieldNotes(ctx, data.notes, MARGIN, y + 6, CONTENT_WIDTH, palette, footerTop, data.stopsOmitted || 0);
    }

    ctx.strokeStyle = palette.panelBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(MARGIN, footerTop);
    ctx.lineTo(CARD_WIDTH - MARGIN, footerTop);
    ctx.stroke();

    drawBrand(ctx, MARGIN, CARD_HEIGHT - 62, palette, 24);
    ctx.font = font(500, 18);
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(t('collections.storyCardFooter'), CARD_WIDTH - MARGIN, CARD_HEIGHT - 62);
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
    const denseCard = ((data.notes && data.notes.length) || 0) >= 5;
    const cardMapHeight = denseCard ? MAP_HEIGHT_DENSE : MAP_HEIGHT;
    const mapView = computeMapView(data.positions || [], CONTENT_WIDTH, cardMapHeight);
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
        drawStoryCard(canvas, data, images, mapView, tiles, theme);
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

    const photoCandidates = [];
    (data.positions || []).forEach((pos, index) => {
        if (pos && pos.photoKey) photoCandidates.push({ pos, number: index + 1 });
    });
    const photoPositions = photoCandidates.slice(0, 4);
    const tasks = photoPositions.map(({ pos, number }, index) =>
        apiFetchPhoto(data.userId, pos.id, { thumb: index > 0 })
            .then(photoBlob => blobToImage(photoBlob))
            .then(({ img, url }) => {
                objectUrls.push(url);
                return { img, number };
            })
            .catch(() => null));
    Promise.all([Promise.all(tasks), loadMapTiles(mapView)])
        .then(([loaded, loadedTiles]) => {
            images = loaded.filter(Boolean).slice(0, 4);
            tiles = loadedTiles || [];
            loading = false;
            loadingEl.classList.add('hidden');
            canvas.classList.remove('hidden');
            themeRow.classList.remove('hidden');
            actionsEl.classList.remove('hidden');
            redraw();
        })
        .catch(error => {
            console.warn('Could not create collection story card:', error);
            loading = false;
            loadingEl.classList.add('hidden');
            errorEl.classList.remove('hidden');
        });
}
