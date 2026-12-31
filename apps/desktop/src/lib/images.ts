import type { PromptImage } from "../types";

const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** Companies refuse larger ones. */
const LIMIT = 5 * 1024 * 1024;

export interface ReadImages {
  images: PromptImage[];
  problems: string[];
}

/**
 * The files to attach for what is pasted. Excel and Word put a picture of the text beside it, which
 * is not what the user copied.
 */
export function filesPasted(data: Pick<DataTransfer, "files" | "getData">): File[] {
  const isFormattedText = data.getData("text/html") !== "" && data.getData("text/plain").trim() !== "";
  return isFormattedText ? [] : [...data.files];
}

export async function readImages(files: File[]): Promise<ReadImages> {
  const read: ReadImages = { images: [], problems: [] };
  for (const file of files) {
    const name = file.name || "The image";
    if (!TYPES.includes(file.type)) {
      const hint = "Type @ to point Kestrel to another file of the project.";
      read.problems.push(`${name} is not a PNG, JPEG, GIF or WebP image. ${hint}`);
    } else if (file.size > LIMIT) {
      read.problems.push(`${name} is larger than 5 MB. Make it smaller, then add it again.`);
    } else {
      try {
        read.images.push({ mediaType: file.type, dataBase64: await toBase64(file) });
      } catch {
        read.problems.push(`${name} could not be read.`);
      }
    }
  }
  return read;
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
