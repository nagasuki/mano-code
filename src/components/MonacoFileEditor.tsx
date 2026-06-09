import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import * as monaco from "monaco-editor";
import { useEffect, useRef } from "react";

type MonacoEnvironmentHost = typeof globalThis & {
  MonacoEnvironment?: {
    getWorker: () => Worker;
  };
};

(globalThis as MonacoEnvironmentHost).MonacoEnvironment = {
  getWorker() {
    return new EditorWorker();
  }
};

interface MonacoFileEditorProps {
  path: string;
  language: string;
  value: string;
  onChange: (value: string) => void;
  onSaveRequested: () => void;
}

monaco.editor.defineTheme("mano-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#1d1e1c",
    "editor.foreground": "#ece7dc",
    "editorLineNumber.foreground": "#77746c",
    "editorLineNumber.activeForeground": "#e7c77b",
    "editorCursor.foreground": "#63d7b2",
    "editor.selectionBackground": "#385f57",
    "editor.lineHighlightBackground": "#272923"
  }
});

export function MonacoFileEditor({
  path,
  language,
  value,
  onChange,
  onSaveRequested
}: MonacoFileEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<monaco.editor.ITextModel | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSaveRequested);

  useEffect(() => {
    onChangeRef.current = onChange;
    onSaveRef.current = onSaveRequested;
  }, [onChange, onSaveRequested]);

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const editor = monaco.editor.create(containerRef.current, {
      automaticLayout: true,
      fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
      fontSize: 13,
      lineHeight: 21,
      minimap: { enabled: false },
      padding: { top: 14, bottom: 14 },
      renderLineHighlight: "line",
      scrollBeyondLastLine: false,
      theme: "mano-dark"
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      onSaveRef.current();
    });

    editorRef.current = editor;

    return () => {
      modelRef.current?.dispose();
      editor.dispose();
      editorRef.current = null;
      modelRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!editorRef.current) {
      return;
    }

    const uri = monaco.Uri.parse(`file:///${path.replace(/\\/g, "/")}`);
    modelRef.current?.dispose();
    const model = monaco.editor.createModel(value, language, uri);
    modelRef.current = model;
    editorRef.current.setModel(model);

    const subscription = model.onDidChangeContent(() => {
      onChangeRef.current(model.getValue());
    });

    return () => {
      subscription.dispose();
    };
  }, [language, path]);

  useEffect(() => {
    const model = modelRef.current;
    if (model && value !== model.getValue()) {
      model.setValue(value);
    }
  }, [value]);

  return <div className="monaco-host" ref={containerRef} />;
}
