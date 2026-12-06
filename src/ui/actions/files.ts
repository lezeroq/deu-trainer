// The backup leaves the device (app.js's export action): shared as a file where the browser can share files (the
// share sheet on a phone; closing it ends the export), else downloaded through a link to an object URL, which goes
// after 1500 ms.
export async function saveExport(file: { name: string; json: string }): Promise<void> {
  const { name, json } = file;
  const blob = new Blob([json], { type: "application/json" });
  const shared = new File([blob], name, { type: "application/json" });
  if ("canShare" in navigator && navigator.canShare({ files: [shared] })) {
    try {
      await navigator.share({ files: [shared], title: name });
      return;
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1500);
}
