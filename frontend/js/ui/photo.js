import { t } from '../i18n.js';

/* ==========================================================================
   Photo helpers (R3: photo per moment)

   The app never uploads the original file: the picked image is decoded, scaled
   down to the configured long edge, flattened onto white and re-encoded as
   JPEG. That keeps the upload a few hundred kilobytes, strips metadata as a
   side effect, and produces upright pixels because the browser applies the
   EXIF orientation while drawing.
   ========================================================================== */

const DEFAULT_MAX_EDGE = 1600;
const DEFAULT_QUALITY = 0.82;
// Mirrors photo.max-upload-bytes on the server; the loop below only kicks in
// for unusually detailed images so a normal photo is one encode.
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

function decodeImage(file) {
    if (typeof createImageBitmap === 'function') {
        return createImageBitmap(file, { imageOrientation: 'from-image' })
            .catch(() => createImageBitmap(file))
            .catch(() => loadImageElement(file));
    }
    return loadImageElement(file);
}

function loadImageElement(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Photo could not be read')); };
        img.src = url;
    });
}

function canvasToJpeg(canvas, quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Photo could not be encoded'));
        }, 'image/jpeg', quality);
    });
}

export async function compressPhoto(file, {
    maxEdge = DEFAULT_MAX_EDGE,
    quality = DEFAULT_QUALITY,
    maxBytes = DEFAULT_MAX_BYTES
} = {}) {
    if (!file || !file.type || !file.type.startsWith('image/')) {
        throw new Error('Not an image');
    }
    const source = await decodeImage(file);
    const sourceWidth = source.width;
    const sourceHeight = source.height;
    const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    if (typeof source.close === 'function') source.close();

    let q = quality;
    let blob = await canvasToJpeg(canvas, q);
    while (blob.size > maxBytes && q > 0.35) {
        q -= 0.12;
        blob = await canvasToJpeg(canvas, q);
    }
    if (blob.size > maxBytes) {
        const small = document.createElement('canvas');
        small.width = Math.max(1, Math.round(width * 0.6));
        small.height = Math.max(1, Math.round(height * 0.6));
        const sctx = small.getContext('2d');
        sctx.fillStyle = '#ffffff';
        sctx.fillRect(0, 0, small.width, small.height);
        sctx.drawImage(canvas, 0, 0, small.width, small.height);
        blob = await canvasToJpeg(small, 0.7);
    }
    if (blob.size > maxBytes) {
        throw new Error('Photo is too large');
    }
    return blob;
}

/* Full-screen photo dialog (native <dialog>, same pattern as the release
   notes). Click on the backdrop or the close button closes it; Escape works
   out of the box. Built lazily and reused. */
let viewer = null;

export function openPhotoViewer(src, alt = '') {
    if (!src) return;
    if (!viewer) {
        viewer = document.createElement('dialog');
        viewer.className = 'photo-viewer';
        viewer.innerHTML = `
            <button type="button" class="photo-viewer-close">\u00d7</button>
            <img class="photo-viewer-img" alt="">`;
        document.body.appendChild(viewer);
        viewer.addEventListener('click', (e) => {
            if (e.target === viewer) viewer.close();
        });
        viewer.querySelector('.photo-viewer-close').addEventListener('click', () => viewer.close());
    }
    const img = viewer.querySelector('.photo-viewer-img');
    img.src = src;
    img.alt = alt;
    const close = viewer.querySelector('.photo-viewer-close');
    close.setAttribute('aria-label', t('photo.close'));
    close.setAttribute('title', t('photo.close'));
    if (typeof viewer.showModal === 'function') viewer.showModal();
    else viewer.setAttribute('open', '');
}
