const languageByExtension: Record<string, string> = {
  cs: "csharp",
  css: "css",
  go: "go",
  html: "html",
  java: "java",
  js: "javascript",
  json: "json",
  jsx: "javascript",
  md: "markdown",
  php: "php",
  py: "python",
  rs: "rust",
  sh: "shell",
  sql: "sql",
  ts: "typescript",
  tsx: "typescript",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml"
};

export function detectLanguage(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  if (!extension) {
    return "plaintext";
  }

  return languageByExtension[extension] ?? "plaintext";
}
