//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.control;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Iterator;
import java.util.Optional;
import java.util.UUID;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import net.gauntlet.locate.me.Control;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * Stores, reads and deletes the optional photo of a position.
 *
 * <p>Only compressed copies live on disk, never the original upload: the server
 * decodes the bytes (which also proves they are an image), checks the header
 * dimensions before decoding, scales to the configured long edge, re-encodes
 * as JPEG and derives a thumbnail from that. The upload limit is the door
 * guard; both the client and the service downscale so a normal upload is a few
 * hundred kilobytes.
 *
 * <p>Files are named after a random key: {@code <key>.jpg} and
 * {@code <key>_thumb.jpg} in the configured directory. A new upload gets a new
 * key, so a changed photo never reuses the URL of its predecessor.
 */
@Control
public class Photos {

    static final System.Logger LOG = System.getLogger(Photos.class.getName());

    static final String PHOTO_SUFFIX = ".jpg";
    static final String THUMB_SUFFIX = "_thumb.jpg";

    static final float FULL_QUALITY = 0.82f;
    static final float THUMB_QUALITY = 0.75f;

    public record Dimensions(int width, int height) {
    }

    @ConfigProperty(name = "photo.directory", defaultValue = "./data/photos")
    String directory;

    @ConfigProperty(name = "photo.max-upload-bytes", defaultValue = "2097152")
    int maxUploadBytes;

    @ConfigProperty(name = "photo.max-dimension", defaultValue = "8000")
    int maxDimension;

    // Pixel-area cap checked before decoding: a small compressed image can
    // expand into hundreds of megabytes of pixels (8000x8000 = 64 MP x 4 bytes
    // ~ 256 MB), which concurrent uploads could turn into a memory denial of
    // service. Normal phone photos are well below this and the app downscales
    // to 1600 px before uploading anyway.
    @ConfigProperty(name = "photo.max-pixels", defaultValue = "12000000")
    long maxPixels;

    static {
        // Read uploads from memory instead of ImageIO's default temp-file cache.
        ImageIO.setUseCache(false);
    }

    @ConfigProperty(name = "photo.max-edge", defaultValue = "1600")
    int maxEdge;

    @ConfigProperty(name = "photo.thumb-edge", defaultValue = "400")
    int thumbEdge;

    public int maxUploadBytes() {
        return this.maxUploadBytes;
    }

    /**
     * Validates, scales and stores an uploaded image; returns the key of the
     * stored pair. Throws {@link IllegalArgumentException} for anything that is
     * not a usable image within the limits.
     */
    public String store(byte[] upload) {
        if (upload == null || upload.length == 0) {
            throw new IllegalArgumentException("Image is empty");
        }
        if (upload.length > this.maxUploadBytes) {
            throw new IllegalArgumentException("Image exceeds the upload limit");
        }
        BufferedImage source = decode(upload);
        BufferedImage full = scale(source, this.maxEdge);
        byte[] fullBytes = encodeJpeg(full, FULL_QUALITY);
        byte[] thumbBytes = encodeJpeg(scale(full, this.thumbEdge), THUMB_QUALITY);

        String key = UUID.randomUUID().toString();
        try {
            Path target = Paths.get(this.directory);
            Files.createDirectories(target);
            Files.write(target.resolve(key + PHOTO_SUFFIX), fullBytes);
            Files.write(target.resolve(key + THUMB_SUFFIX), thumbBytes);
        } catch (IOException e) {
            LOG.log(System.Logger.Level.WARNING, "Could not store photo: {0}", e.getMessage());
            throw new UncheckedIOException(e);
        }
        LOG.log(System.Logger.Level.DEBUG, "Stored photo {0} ({1} bytes full, {2} bytes thumb)",
                key, fullBytes.length, thumbBytes.length);
        return key;
    }

    public Optional<byte[]> read(String key, boolean thumb) {
        if (key == null || key.isBlank()) {
            return Optional.empty();
        }
        Path file = Paths.get(this.directory).resolve(key + (thumb ? THUMB_SUFFIX : PHOTO_SUFFIX));
        try {
            return Files.isReadable(file) ? Optional.of(Files.readAllBytes(file)) : Optional.empty();
        } catch (IOException e) {
            LOG.log(System.Logger.Level.WARNING, "Could not read photo {0}: {1}", key, e.getMessage());
            return Optional.empty();
        }
    }

    /**
     * Reads pixel dimensions from the JPEG header only (no full decode), used
     * for accurate og:image:width/height metadata of public share previews.
     */
    public Optional<Dimensions> dimensions(String key, boolean thumb) {
        if (key == null || key.isBlank()) {
            return Optional.empty();
        }
        Path file = Paths.get(this.directory).resolve(key + (thumb ? THUMB_SUFFIX : PHOTO_SUFFIX));
        if (!Files.isReadable(file)) {
            return Optional.empty();
        }
        try (ImageInputStream input = ImageIO.createImageInputStream(file.toFile())) {
            if (input == null) {
                return Optional.empty();
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) {
                return Optional.empty();
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                return Optional.of(new Dimensions(reader.getWidth(0), reader.getHeight(0)));
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            LOG.log(System.Logger.Level.WARNING, "Could not read photo dimensions {0}: {1}", key, e.getMessage());
            return Optional.empty();
        }
    }

    public void delete(String key) {
        if (key == null || key.isBlank()) {
            return;
        }
        Path target = Paths.get(this.directory);
        try {
            Files.deleteIfExists(target.resolve(key + PHOTO_SUFFIX));
            Files.deleteIfExists(target.resolve(key + THUMB_SUFFIX));
        } catch (IOException e) {
            LOG.log(System.Logger.Level.WARNING, "Could not delete photo {0}: {1}", key, e.getMessage());
        }
    }

    BufferedImage decode(byte[] upload) {
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(upload))) {
            if (input == null) {
                throw new IllegalArgumentException("Unsupported image format");
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) {
                throw new IllegalArgumentException("Unsupported image format");
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                // Header dimensions first: a decompression bomb must be refused
                // before the full pixel buffer is allocated.
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width > this.maxDimension || height > this.maxDimension
                        || (long) width * height > this.maxPixels) {
                    throw new IllegalArgumentException("Image dimensions are out of range");
                }
                BufferedImage image = reader.read(0);
                if (image == null) {
                    throw new IllegalArgumentException("Unsupported image format");
                }
                return image;
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            throw new IllegalArgumentException("Image could not be decoded", e);
        }
    }

    static BufferedImage scale(BufferedImage source, int maxEdge) {
        int sourceWidth = source.getWidth();
        int sourceHeight = source.getHeight();
        double factor = Math.min(1.0, (double) maxEdge / Math.max(sourceWidth, sourceHeight));
        int width = Math.max(1, (int) Math.round(sourceWidth * factor));
        int height = Math.max(1, (int) Math.round(sourceHeight * factor));
        BufferedImage target = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = target.createGraphics();
        try {
            // JPEG has no alpha channel: flatten transparent images onto white.
            graphics.setColor(Color.WHITE);
            graphics.fillRect(0, 0, width, height);
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION,
                    RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            graphics.setRenderingHint(RenderingHints.KEY_RENDERING,
                    RenderingHints.VALUE_RENDER_QUALITY);
            graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING,
                    RenderingHints.VALUE_ANTIALIAS_ON);
            graphics.drawImage(source, 0, 0, width, height, null);
        } finally {
            graphics.dispose();
        }
        return target;
    }

    static byte[] encodeJpeg(BufferedImage image, float quality) {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        try (ByteArrayOutputStream out = new ByteArrayOutputStream();
                ImageOutputStream stream = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(stream);
            ImageWriteParam params = writer.getDefaultWriteParam();
            params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            params.setCompressionQuality(quality);
            writer.write(null, new IIOImage(image, null, null), params);
            stream.flush();
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            writer.dispose();
        }
    }
}
