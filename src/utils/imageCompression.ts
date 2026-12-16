
/**
 * Compresses and resizes an image file using the browser's Canvas API.
 * 
 * @param file The original image file.
 * @param maxWidth The maximum width of the output image.
 * @param quality The quality of the output JPEG (0 to 1).
 * @returns A Promise that resolves to the compressed Blob.
 */
export const compressImage = (
    file: File,
    maxWidth: number = 1920,
    quality: number = 0.8
): Promise<File> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = (height * maxWidth) / width;
                    width = maxWidth;
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Could not get canvas context'));
                    return;
                }

                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob(
                    (blob) => {
                        if (!blob) {
                            reject(new Error('Compression failed'));
                            return;
                        }
                        // Create a new File object with the same name but likely changed extension/type if forced to jpeg
                        // However, keeping original name is good, but type will be jpeg/png
                        const newFile = new File([blob], file.name, {
                            type: 'image/jpeg',
                            lastModified: Date.now(),
                        });
                        resolve(newFile);
                    },
                    'image/jpeg',
                    quality
                );
            };
            img.onerror = (error) => reject(error);
        };
        reader.onerror = (error) => reject(error);
    });
};

const canvasHasTransparency = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
): boolean => {
    try {
        const { data } = ctx.getImageData(0, 0, width, height);
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] < 255) return true;
        }
        return false;
    } catch {
        return true;
    }
};

const renderToBlob = (
    img: HTMLImageElement,
    maxDimension: number,
    mimeType: 'image/png' | 'image/jpeg',
    quality?: number
): Promise<{ blob: Blob; ctx: CanvasRenderingContext2D; width: number; height: number }> => {
    return new Promise((resolve, reject) => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
                height = Math.round((height * maxDimension) / width);
                width = maxDimension;
            } else {
                width = Math.round((width * maxDimension) / height);
                height = maxDimension;
            }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
            reject(new Error('No se pudo inicializar el lienzo para optimizar la imagen.'));
            return;
        }

        if (mimeType === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        canvas.toBlob(
            (blob) => {
                if (!blob) {
                    reject(new Error('Error al comprimir la imagen.'));
                    return;
                }
                resolve({ blob, ctx, width: canvas.width, height: canvas.height });
            },
            mimeType,
            quality
        );
    });
};

/**
 * Optimizes large company logos before uploading to Storage so users can upload
 * high-resolution images (up to 20MB) without hitting storage bucket limits,
 * while preserving PNG transparency and jsPDF/thermal-printer compatibility.
 */
export const optimizeLogoImage = async (
    file: File,
    targetMaxBytes: number = 1.5 * 1024 * 1024
): Promise<File> => {
    if (file.type === 'image/svg+xml' || file.size <= targetMaxBytes) {
        return file;
    }

    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
            image.src = objectUrl;
        });

        const baseName = file.name.replace(/\.[^/.]+$/, '') || 'logo';
        const isJpeg = file.type === 'image/jpeg' || file.type === 'image/jpg';

        if (isJpeg) {
            let { blob } = await renderToBlob(img, 1200, 'image/jpeg', 0.88);
            if (blob.size > 3 * 1024 * 1024) {
                ({ blob } = await renderToBlob(img, 1000, 'image/jpeg', 0.78));
            }
            return new File([blob], `${baseName}.jpg`, {
                type: 'image/jpeg',
                lastModified: Date.now(),
            });
        }

        // First render as PNG to inspect alpha channel and preserve transparency if present
        const firstPass = await renderToBlob(img, 1200, 'image/png');
        const hasAlpha = canvasHasTransparency(firstPass.ctx, firstPass.width, firstPass.height);

        if (!hasAlpha) {
            let { blob } = await renderToBlob(img, 1200, 'image/jpeg', 0.88);
            if (blob.size > 3 * 1024 * 1024) {
                ({ blob } = await renderToBlob(img, 1000, 'image/jpeg', 0.78));
            }
            return new File([blob], `${baseName}.jpg`, {
                type: 'image/jpeg',
                lastModified: Date.now(),
            });
        }

        let pngBlob = firstPass.blob;
        if (pngBlob.size > 3.5 * 1024 * 1024) {
            ({ blob: pngBlob } = await renderToBlob(img, 800, 'image/png'));
        }

        return new File([pngBlob], `${baseName}.png`, {
            type: 'image/png',
            lastModified: Date.now(),
        });
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
};
