import("./rankdate.js?v=20260625_captains_form")
  .catch((error) => {
    window.__rankdateImportError = {
      message: error?.message || String(error),
      stack: error?.stack || "",
    };
    console.error("rankdate import failed", error);
  });
