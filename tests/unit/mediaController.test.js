const sharp = require('sharp');
const googleCredentials = require('../../src/infrastructure/config/googleCredentials');
const mediaController = require('../../src/application/controllers/mediaController');

describe('MediaController image hardening & lazy initialization', () => {
    afterEach(() => {
        mediaController.storage = null;
        jest.restoreAllMocks();
    });

    test('keeps GCS Storage lazy-initialized and removes retired uploadBuffer/uploadRawBuffer/handleDeleteMedia', () => {
        expect(mediaController._storage).toBeNull();
        expect(mediaController.uploadBuffer).toBeUndefined();
        expect(mediaController.uploadRawBuffer).toBeUndefined();
        expect(mediaController.handleDeleteMedia).toBeUndefined();
    });

    test('uses resolveStorageAuthOptions when initializing lazy GCS Storage client', () => {
        const original = googleCredentials.resolveStorageAuthOptions;
        const resolverMock = jest.fn().mockReturnValue({});
        googleCredentials.resolveStorageAuthOptions = resolverMock;
        try {
            const client = mediaController.storage;
            expect(client).toBeDefined();
            expect(resolverMock).toHaveBeenCalledWith('MediaController');
        } finally {
            googleCredentials.resolveStorageAuthOptions = original;
        }
    });

    test('validates and converts a real PNG buffer to WebP', async () => {
        const png = await sharp({
            create: {
                width: 8,
                height: 8,
                channels: 4,
                background: { r: 10, g: 20, b: 30, alpha: 1 }
            }
        }).png().toBuffer();

        await expect(mediaController._validateImageBuffer(png)).resolves.toEqual(
            expect.objectContaining({ format: 'png', width: 8, height: 8 })
        );

        const optimized = await mediaController._optimizeImage(png);
        await expect(sharp(optimized).metadata()).resolves.toEqual(
            expect.objectContaining({ format: 'webp', width: 8, height: 8 })
        );
    });

    test('rejects spoofed or malformed image content', async () => {
        await expect(
            mediaController._validateImageBuffer(Buffer.from('<script>alert(1)</script>'))
        ).rejects.toThrow();
    });

    test('rejects legacy media folders (cursos, carreras, audio, tts_cache) on uploadFile', async () => {
        const validBuf = Buffer.from('test');
        for (const retiredFolder of ['cursos', 'carreras', 'audio', 'audio-cards', 'tts_cache']) {
            await expect(
                mediaController.uploadFile({ buffer: validBuf, originalname: 'x.png', mimetype: 'image/png' }, retiredFolder)
            ).rejects.toThrow();
        }
    });
});
