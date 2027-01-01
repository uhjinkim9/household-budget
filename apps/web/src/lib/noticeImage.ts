/**
 * 어드민 팝업 공지 썸네일: 고른 이미지 파일을 브라우저에서 리사이즈·압축해
 * 서버 한도(data URL 700,000자 이하, 원본 500KB 이하) 안의 data URL로 바꾼다.
 * 별도 S3 없이 DB에 저장하기 위한 처리다.
 */

export const NOTICE_THUMBNAIL_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
export const NOTICE_THUMBNAIL_ACCEPT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];
/** 원본 파일 상한(10MB). 이보다 큰 파일은 고르는 즉시 안내한다. */
export const NOTICE_THUMBNAIL_MAX_FILE_BYTES = 10 * 1024 * 1024;
/** 서버 data URL 상한(700,000자)보다 여유를 둔 목표 길이. */
const TARGET_DATA_URL_LENGTH = 500_000;
const MAX_EDGE = 800;
const QUALITIES = [0.86, 0.76, 0.66, 0.56];

export class NoticeImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoticeImageError";
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new NoticeImageError("이미지 파일을 읽지 못했어요."));
    reader.onerror = () =>
      reject(new NoticeImageError("이미지 파일을 읽지 못했어요."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new NoticeImageError("이미지를 열지 못했어요. 다른 파일을 골라 주세요."));
    image.src = src;
  });
}

function drawScaled(
  image: HTMLImageElement,
  maxEdge: number,
): HTMLCanvasElement {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new NoticeImageError("이 이미지를 줄일 수 없어요.");
  // JPEG로 바꿀 때 투명 영역이 검게 보이지 않도록 흰 바탕을 깐다.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export type ThumbnailFileResult = {
  dataUrl: string;
  /** 원본을 그대로 쓴 경우(작은 GIF)가 아니면 JPEG로 다시 압축했다. */
  converted: boolean;
  approxKb: number;
};

export async function fileToNoticeThumbnail(
  file: File,
): Promise<ThumbnailFileResult> {
  if (!NOTICE_THUMBNAIL_ACCEPT_TYPES.includes(file.type))
    throw new NoticeImageError("png·jpeg·webp·gif 이미지만 올릴 수 있어요.");
  if (file.size > NOTICE_THUMBNAIL_MAX_FILE_BYTES)
    throw new NoticeImageError("10MB 이하 이미지를 골라 주세요.");

  const original = await readAsDataUrl(file);
  const toResult = (dataUrl: string, converted: boolean) => ({
    dataUrl,
    converted,
    approxKb: Math.round(((dataUrl.length * 3) / 4 / 1024) * 10) / 10,
  });
  // 움직이는 GIF는 작으면 원본 그대로 둔다(캔버스로 옮기면 첫 프레임만 남는다).
  if (file.type === "image/gif" && original.length <= TARGET_DATA_URL_LENGTH)
    return toResult(original, false);

  const image = await loadImage(original);
  let maxEdge = MAX_EDGE;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const canvas = drawScaled(image, maxEdge);
    for (const quality of QUALITIES) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= TARGET_DATA_URL_LENGTH)
        return toResult(dataUrl, true);
    }
    maxEdge = Math.round(maxEdge * 0.75);
  }
  throw new NoticeImageError(
    "이미지를 500KB 이하로 줄이지 못했어요. 더 작은 이미지를 골라 주세요.",
  );
}
