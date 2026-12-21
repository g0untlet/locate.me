//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class PhotosTest {

    static Photos photos() {
        Photos photos = new Photos();
        photos.directory = "target/test-photos/unit-" + UUID.randomUUID();
        photos.maxUploadBytes = 2_000_000;
        photos.maxDimension = 8000;
        photos.maxPixels = 12_000_000;
        photos.maxEdge = 1600;
        photos.thumbEdge = 400;
        return photos;
    }

    static byte[] image(int width, int height, String format) throws Exception {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = img.createGraphics();
        try {
            graphics.setColor(new Color(10, 120, 200));
            graphics.fillRect(0, 0, width, height);
            graphics.setColor(Color.WHITE);
            graphics.fillRect(width / 4, height / 4, width / 2, height / 2);
        } finally {
            graphics.dispose();
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    static BufferedImage decode(byte[] bytes) throws Exception {
        return ImageIO.read(new ByteArrayInputStream(bytes));
    }

    @Test
    void storesACompressedCopyAndAThumbnail() throws Exception {
        Photos photos = photos();

        String key = photos.store(image(3200, 2000, "png"));

        assertThat(key).matches("[0-9a-f-]{36}");
        byte[] full = photos.read(key, false).orElseThrow();
        byte[] thumb = photos.read(key, true).orElseThrow();
        // JPEG magic bytes: the stored copies are re-encoded, never the upload.
        assertThat(full[0]).isEqualTo((byte) 0xFF);
        assertThat(full[1]).isEqualTo((byte) 0xD8);
        assertThat(decode(full).getWidth()).isEqualTo(1600);
        assertThat(decode(full).getHeight()).isEqualTo(1000);
        assertThat(decode(thumb).getWidth()).isEqualTo(400);
        assertThat(decode(thumb).getHeight()).isEqualTo(250);
    }

    @Test
    void rejectsNonImagesOversizedUploadsAndHugeDimensions() throws Exception {
        Photos photos = photos();
        assertThatThrownBy(() -> photos.store("not an image".getBytes()))
                .isInstanceOf(IllegalArgumentException.class);

        photos.maxUploadBytes = 100;
        assertThatThrownBy(() -> photos.store(image(3200, 2000, "png")))
                .isInstanceOf(IllegalArgumentException.class);

        photos.maxUploadBytes = 2_000_000;
        photos.maxDimension = 1000;
        assertThatThrownBy(() -> photos.store(image(1200, 800, "png")))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void rejectsImagesAboveThePixelCap() throws Exception {
        Photos photos = photos();
        photos.maxDimension = 4096;
        photos.maxPixels = 500_000;

        assertThatThrownBy(() -> photos.store(image(1000, 600, "png")))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void readsDimensionsFromStoredHeader() throws Exception {
        Photos photos = photos();
        String key = photos.store(image(3200, 2000, "png"));

        assertThat(photos.dimensions(key, false)).contains(new Photos.Dimensions(1600, 1000));
        assertThat(photos.dimensions(key, true)).contains(new Photos.Dimensions(400, 250));
        assertThat(photos.dimensions("missing-key", true)).isEmpty();
        assertThat(photos.dimensions(null, true)).isEmpty();
    }

    @Test
    void deleteRemovesBothFiles() throws Exception {
        Photos photos = photos();
        String key = photos.store(image(800, 600, "jpeg"));

        assertThat(photos.read(key, false)).isPresent();
        photos.delete(key);

        assertThat(photos.read(key, false)).isEmpty();
        assertThat(photos.read(key, true)).isEmpty();
    }
}
