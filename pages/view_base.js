import { db } from "../firebase.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

export async function loadDocToView({ collectionName, titleElId, contentElId }) {
  const params = new URLSearchParams(location.search);
  const id = params.get("id");

  const titleBox = document.getElementById(titleElId);
  const contentBox = document.getElementById(contentElId);

  if (!id) {
    if (titleBox) titleBox.textContent = "잘못된 접근";
    if (contentBox) contentBox.textContent = "";
    return;
  }

  const ref = doc(db, collectionName, id);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    if (titleBox) titleBox.textContent = "문서를 찾을 수 없음";
    if (contentBox) contentBox.textContent = "";
    return;
  }

  const data = snap.data();
  if (titleBox) titleBox.textContent = data.title || "(제목 없음)";
  if (contentBox) contentBox.textContent = data.content || "";
}
