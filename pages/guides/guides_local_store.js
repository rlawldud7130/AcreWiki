const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export const IS_LOCAL_GUIDE_MODE = LOCAL_HOSTS.has(location.hostname);

const GUIDE_KEY = "acerwiki.local.guides.v1";
const COMMENT_KEY = "acerwiki.local.guide-comments.v1";

function read(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function id() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
    reader.readAsDataURL(file);
  });
}

async function blocksFromForm(form) {
  const raw = JSON.parse(String(form.get("blocks") || "[]"));
  const blocks = [];
  for (const block of raw) {
    if (block?.type === "text" && String(block.text || "").trim()) {
      blocks.push({ type: "text", text: String(block.text), html: String(block.html || "") });
    } else if (block?.type === "image") {
      const rawImages = Array.isArray(block.images) && block.images.length ? block.images.slice(0, 3) : [block];
      const images = [];
      const defaultImageWidth = Math.max(20, Math.floor(100 / rawImages.length));
      for (const image of rawImages) {
        const file = image.fileKey ? form.get(image.fileKey) : null;
        const src = file instanceof File && file.size ? await fileToDataUrl(file) : String(image.src || "");
        const imageRotationValue = Number(image.rotation ?? block.rotation) || 0;
        const imageRotation = ((imageRotationValue + 180) % 360 + 360) % 360 - 180;
        const imageWidth = Math.min(100, Math.max(20, Number(image.width ?? block.width) || defaultImageWidth));
        if (src) images.push({ src, rotation: imageRotation, width: imageWidth });
      }
      const align = ["left", "center", "right"].includes(block.align) ? block.align : "center";
      const width = Math.min(100, Math.max(20, Number(block.width) || 100));
      const rotationValue = Number(block.rotation) || 0;
      const rotation = ((rotationValue + 180) % 360 + 360) % 360 - 180;
      const height = Math.min(480, Math.max(160, Number(block.height) || 260));
      if (images.length) blocks.push({
        type: "image",
        src: images[0].src,
        images,
        align,
        width,
        rotation,
        height,
      });
    }
  }
  return blocks;
}

function formValue(form, key) {
  return String(form.get(key) || "").trim();
}

export async function requestLocalGuideApi(url, options = {}) {
  const parsedUrl = new URL(url, location.href);
  const form = options.body instanceof FormData ? options.body : new FormData();
  const action = formValue(form, "action") || parsedUrl.searchParams.get("action") || "list";
  let guides = read(GUIDE_KEY);
  let comments = read(COMMENT_KEY);

  if (action === "list") return { ok: true, items: guides };

  if (action === "get") {
    const guideId = parsedUrl.searchParams.get("id") || "";
    const index = guides.findIndex((item) => item.id === guideId);
    if (index < 0) throw new Error("공략을 찾을 수 없습니다.");
    guides[index] = { ...guides[index], views: Math.max(0, Number(guides[index].views) || 0) + 1 };
    write(GUIDE_KEY, guides);
    return { ok: true, item: guides[index] };
  }

  if (action === "comments") {
    const guideId = parsedUrl.searchParams.get("guideId") || "";
    return { ok: true, comments: comments.filter((comment) => comment.guideId === guideId) };
  }

  if (action === "polish") {
    const blocks = JSON.parse(formValue(form, "blocks") || "[]");
    return { ok: true, guide: { title: formValue(form, "title"), blocks } };
  }

  if (action === "create" || action === "update") {
    const blocks = await blocksFromForm(form);
    const now = new Date().toISOString();
    const oldIndex = action === "update" ? guides.findIndex((item) => item.id === formValue(form, "id")) : -1;
    if (action === "update" && oldIndex < 0) throw new Error("수정할 공략을 찾을 수 없습니다.");
    const old = oldIndex >= 0 ? guides[oldIndex] : {};
    const text = blocks.find((block) => block.type === "text")?.text || "";
    const image = blocks.find((block) => block.type === "image")?.src || "../../img/main.png";
    const item = {
      ...old,
      id: old.id || id(),
      title: formValue(form, "title"),
      labelText: formValue(form, "labelText"),
      labelColor: formValue(form, "labelColor") || "#8B6B42",
      content: text,
      thumbnail: image,
      blocks,
      views: Number(old.views) || 0,
      authorUid: formValue(form, "authorUid"),
      authorName: formValue(form, "authorName") || "로컬 관리자",
      authorEmail: formValue(form, "authorEmail"),
      createdAt: old.createdAt || now,
      updatedAt: now,
    };
    if (oldIndex >= 0) guides[oldIndex] = item;
    else guides.push(item);
    write(GUIDE_KEY, guides);
    return { ok: true, item };
  }

  if (action === "delete") {
    const guideId = formValue(form, "id");
    write(GUIDE_KEY, guides.filter((item) => item.id !== guideId));
    write(COMMENT_KEY, comments.filter((comment) => comment.guideId !== guideId));
    return { ok: true };
  }

  if (action === "comment") {
    const comment = {
      id: id(),
      guideId: formValue(form, "guideId"),
      parentId: formValue(form, "parentId"),
      body: formValue(form, "body"),
      authorUid: formValue(form, "authorUid"),
      authorName: formValue(form, "authorName") || "로컬 관리자",
      authorProfileImage: formValue(form, "authorProfileImage"),
      createdAt: new Date().toISOString(),
    };
    comments.push(comment);
    write(COMMENT_KEY, comments);
    return { ok: true, comment };
  }

  if (action === "delete_comment") {
    const guideId = formValue(form, "guideId");
    const commentId = formValue(form, "commentId");
    comments = comments.filter((comment) => !(
      comment.guideId === guideId && (comment.id === commentId || comment.parentId === commentId)
    ));
    write(COMMENT_KEY, comments);
    return { ok: true };
  }

  throw new Error(`지원하지 않는 로컬 요청입니다: ${action}`);
}
