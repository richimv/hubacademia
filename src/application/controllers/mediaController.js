const { Storage } = require('@google-cloud/storage');
const path = require('path');
const sharp = require('sharp');
const { pipeline } = require('node:stream/promises');
const googleCredentials = require('../../infrastructure/config/googleCredentials');

const ALLOWED_MEDIA_PREFIXES = new Set([
    'cases',
    'questions',
    'explanations',
    'thumbnails',
    'editor-content',
    'recursos',
    'flashcards'
]);

const DIRECT_IMAGE_TYPES = Object.freeze({
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif'
});

// Study/editor assets can be reused across questions, cases and saved HTML.
// Detaching a reference is not proof that the object is unreferenced globally.
const SHARED_ASSET_PREFIXES = new Set([
    'cases',
    'questions',
    'explanations',
    'editor-content',
    'recursos',
    'thumbnails'
]);

function normalizeMediaPath(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) return null;

    let value = rawPath.trim();
    try {
        value = decodeURIComponent(value);
    } catch (error) {
        return null;
    }

    value = value.replace(/\\/g, '/');
    if (value.startsWith('/') || value.includes('\0') || value.includes('..')) return null;

    const normalized = path.posix.normalize(value);
    if (normalized === '.' || normalized.startsWith('../') || normalized.includes('/../')) return null;

    const prefix = normalized.split('/')[0];
    if (!ALLOWED_MEDIA_PREFIXES.has(prefix)) return null;
    return normalized;
}

function extractMediaPath(rawValue) {
    if (typeof rawValue !== 'string' || !rawValue.trim()) return null;

    let value = rawValue.trim();
    try {
        if (/^https?:\/\//i.test(value)) {
            const parsed = new URL(value);
            const fileParam = parsed.searchParams.get('file') || parsed.searchParams.get('path');
            if (fileParam) value = fileParam;
            else return null;
        } else if (value.includes('?file=')) {
            value = value.split('?file=')[1].split('&')[0];
        } else if (value.includes('?path=')) {
            value = value.split('?path=')[1].split('&')[0];
        }
    } catch (error) {
        return null;
    }

    return normalizeMediaPath(value);
}

class MediaController {
    constructor() {
        this._storage = null;
        this.bucketName = process.env.GCS_BUCKET_NAME || 'chatbot-tutor-medical-images';
    }

    get storage() {
        if (!this._storage) {
            const resolveAuth = typeof googleCredentials.resolveStorageAuthOptions === 'function'
                ? googleCredentials.resolveStorageAuthOptions
                : googleCredentials.resolveGoogleAuthOptions;
            this._storage = new Storage(resolveAuth('MediaController'));
        }
        return this._storage;
    }

    set storage(value) {
        this._storage = value;
    }

    async _validateImageBuffer(buffer) {
        const image = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'warning' });
        const metadata = await image.metadata();
        if (!['jpeg', 'png', 'webp'].includes(metadata.format)) {
            throw new Error('El contenido del archivo no corresponde a una imagen JPG, PNG o WebP válida.');
        }
        return metadata;
    }

    async _optimizeImage(buffer) {
        await this._validateImageBuffer(buffer);
        return sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'warning' })
            .rotate()
            .resize({ width: 1000, withoutEnlargement: true })
            .webp({ quality: 80, smartSubsampling: true })
            .toBuffer();
    }

    /**
     * Sube un archivo a GCS con optimización automática a WebP.
     * Retorna su ruta relativa (ej: 'explanations/nombre.webp').
     */
    async uploadFile(file, folder = 'explanations', optimize = true, ownerId = null) {
        try {
            if (!file?.buffer || !Buffer.isBuffer(file.buffer)) throw new Error('Archivo de imagen inválido.');
            if (!ALLOWED_MEDIA_PREFIXES.has(folder)) throw new Error('Carpeta de media no permitida.');
            const bucket = this.storage.bucket(this.bucketName);

            let buffer = file.buffer;
            let fileName = file.originalname.replace(/[^a-z0-9.]/gi, '_').toLowerCase();
            let contentType = file.mimetype;

            if (contentType.startsWith('image/')) {
                if (optimize) {
                    buffer = await this._optimizeImage(buffer);
                    const baseName = path.parse(fileName).name;
                    fileName = `${baseName}.webp`;
                    contentType = 'image/webp';
                } else {
                    await this._validateImageBuffer(buffer);
                }
            }

            const finalFileName = `${Date.now()}-${fileName}`;
            const gcsPath = `${folder}/${finalFileName}`;
            const gcsFile = bucket.file(gcsPath);

            const saveOptions = {
                metadata: {
                    contentType,
                    cacheControl: 'public, max-age=31536000'
                }
            };
            if (ownerId) saveOptions.metadata.metadata = { ownerId: String(ownerId) };
            await gcsFile.save(buffer, saveOptions);

            return gcsPath;
        } catch (error) {
            console.error('❌ Error subiendo a GCS:', error);
            throw new Error('Error al subir el archivo al almacenamiento en la nube.');
        }
    }

    /**
     * Elimina un archivo de GCS de forma segura.
     */
    async deleteFile(gcsPath, options = {}) {
        const normalizedPath = extractMediaPath(gcsPath);
        if (!normalizedPath) return false;
        if (SHARED_ASSET_PREFIXES.has(normalizedPath.split('/')[0]) && options.deleteSharedAsset !== true) {
            return false;
        }

        try {
            const bucket = this.storage.bucket(this.bucketName);
            const file = bucket.file(normalizedPath);
            const [exists] = await file.exists();

            if (!exists) return false;

            if (options.requireAuthorization) {
                const isAdmin = options.isAdmin === true;
                if (!isAdmin) {
                    if (!options.actorId || !normalizedPath.startsWith('flashcards/')) return false;
                    const [metadata] = await file.getMetadata();
                    const ownerId = metadata?.metadata?.ownerId;
                    if (!ownerId || String(ownerId) !== String(options.actorId)) return false;
                }
            }

            await file.delete();
            return true;
        } catch (error) {
            console.error(`⚠️ Error eliminando archivo de GCS (${normalizedPath}):`, error.message);
            return false;
        }
    }

    async serveGCSPreview(req, res) {
        return this._serveGCSByPath(req, res, true);
    }

    async serveGCSGeneral(req, res) {
        return this._serveGCSByPath(req, res, false);
    }

    async _serveGCSByPath(req, res, isAdminOnly = false) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
        try {
            let gcsPath = req.query.file || req.query.path;

            if (gcsPath === 'media/gcs' || gcsPath === 'media/explanation' || gcsPath === 'media/preview') {
                return res.status(502).send('Error de Enrutamiento en Producción: Conflicto de Vercel Route Parameter detectado. Los nuevos archivos usarán "?file=".');
            }

            if (!gcsPath) return res.status(400).send('Falta el parámetro de archivo (file/path).');
            gcsPath = normalizeMediaPath(gcsPath);
            if (!gcsPath) return res.status(403).send('Ruta de media no permitida.');

            const bucket = this.storage.bucket(this.bucketName);
            const file = bucket.file(gcsPath);
            const ext = path.extname(gcsPath).toLowerCase();
            const isDownload = req.query.download === 'true' || req.query.download === '1';

            if (!isAdminOnly && req.method === 'GET' && !isDownload &&
                req.query.delivery === 'direct' && DIRECT_IMAGE_TYPES[ext]) {
                try {
                    const [signedUrl] = await file.getSignedUrl({
                        version: 'v4',
                        action: 'read',
                        expires: Date.now() + 60 * 60 * 1000,
                        responseType: DIRECT_IMAGE_TYPES[ext],
                        responseDisposition: 'inline'
                    });
                    res.setHeader('Location', signedUrl);
                    return res.status(302).end();
                } catch (error) {
                    console.warn('[GCS_SIGN_FALLBACK]', { code: error.code || 'SIGNING_UNAVAILABLE' });
                }
            }

            const [exists] = await file.exists();
            if (!exists) {
                return res.status(404).send('Archivo no encontrado en GCS.');
            }

            const contentTypes = {
                ...DIRECT_IMAGE_TYPES,
                '.svg': 'image/svg+xml',
                '.pdf': 'application/pdf',
                '.mp4': 'video/mp4',
                '.webm': 'video/webm',
                '.mov': 'video/quicktime',
                '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            };

            const baseName = path.basename(gcsPath);

            res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
            const forceDownload = isDownload || ext === '.svg';
            res.setHeader('Content-Disposition', forceDownload ? `attachment; filename="${baseName}"` : 'inline');
            const isStudyImage = /^(cases|questions|explanations|thumbnails|editor-content|recursos)\//.test(gcsPath) && DIRECT_IMAGE_TYPES[ext];
            res.setHeader('Cache-Control', !isAdminOnly && isStudyImage && !isDownload
                ? 'public, max-age=86400' : 'private, no-store');
            res.setHeader('Vercel-CDN-Cache-Control', !isAdminOnly && isStudyImage && !isDownload
                ? 'public, max-age=86400' : 'no-store');

            await pipeline(file.createReadStream(), res);
        } catch (error) {
            console.error('[GCS_READ_FAILED]', { code: error.code || 'UNKNOWN' });
            if (res.headersSent || res.destroyed) return;
            res.removeHeader('Content-Disposition');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
            res.status(error.code === 404 ? 404 : 503).type('text/plain').send('No se pudo recuperar el archivo multimedia.');
        }
    }
}

module.exports = new MediaController();
