/**
 * iPhone 相機照片端側壓縮模組
 * 將動輒 4-8MB 的高像素貨架照片壓縮為 ~120-200KB JPEG Base64，確保超市地庫 4G 網絡 2-3 秒內完成 Gemini 辨識。
 */

export function compressLabelImage(file, maxDimension = 1280, quality = 0.78) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('未選擇任何圖片'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('讀取圖片失敗，請重新拍攝'));

    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error('圖片格式無法解析，請改拍 JPG/PNG 照片'));
      img.onload = () => {
        try {
          let { width, height } = img;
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
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
          resolve({
            dataUrl,
            base64,
            mimeType: 'image/jpeg',
            width,
            height,
            sizeKb: Math.round((base64.length * 3) / 4 / 1024),
          });
        } catch (err) {
          reject(new Error(`圖片壓縮失敗：${err.message}`));
        }
      };
      img.src = event.target.result;
    };

    reader.readAsDataURL(file);
  });
}

/**
 * 購物小票專用高解析壓縮（保留 2048px 長邊讓細小的「單品促銷 -0.40」字體依然清晰銳利）
 */
export function compressReceiptImage(file) {
  return compressLabelImage(file, 2048, 0.85);
}
