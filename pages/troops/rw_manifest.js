// rw_manifest.js
export async function loadWeaponManifest() {
  const res = await fetch("/img/weapons/manifest.json", { cache: "no-store" });
  if (!res.ok) return [];
  const json = await res.json();
  const files = Array.isArray(json.files) ? json.files : [];
  return files
    .filter((f) => typeof f === "string")
    .filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f));
}
