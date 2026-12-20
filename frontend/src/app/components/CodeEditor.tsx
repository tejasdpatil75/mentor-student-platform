
"use client";

import { useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import type { editor, Position } from "monaco-editor";

type Language = "javascript" | "python";

type RemoteCursor = {
  userId: string;
  name: string;
  lineNumber: number;
  column: number;
} | null;

type CodeEditorProps = {
  code: string;
  language: Language;
  onCodeChange: (value: string) => void;
  onLanguageChange: (value: Language) => void;
  output: string;
  outputError: boolean;
  onOutputChange: (output: string, isError: boolean) => void;
  onCursorChange: (position: { lineNumber: number; column: number }) => void;
  remoteCursor: RemoteCursor;
};

declare global {
  interface Window {
    loadPyodide?: (options?: {
      indexURL?: string;
    }) => Promise<{
      runPythonAsync: (code: string) => Promise<unknown>;
      runPython: (code: string) => unknown;
    }>;
  }
}

export default function CodeEditor({
  code,
  language,
  onCodeChange,
  onLanguageChange,
  output,
  outputError,
  onOutputChange,
  onCursorChange,
  remoteCursor,
}: CodeEditorProps) {
  const [isRunning, setIsRunning] = useState(false);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const decorationIdsRef = useRef<string[]>([]);

  function handleEditorMount(
    instance: editor.IStandaloneCodeEditor
  ) {
    editorRef.current = instance;

    instance.onDidChangeCursorPosition((event) => {
      onCursorChange({
        lineNumber: event.position.lineNumber,
        column: event.position.column,
      });
    });
  }

  // Display the other participant's cursor inside Monaco.
  useEffect(() => {
    const instance = editorRef.current;
    const model = instance?.getModel();

    if (!instance || !model) return;

    if (!remoteCursor) {
      decorationIdsRef.current = instance.deltaDecorations(
        decorationIdsRef.current,
        []
      );
      return;
    }

    const position: Position = model.validatePosition({
      lineNumber: remoteCursor.lineNumber,
      column: remoteCursor.column,
    });

    decorationIdsRef.current = instance.deltaDecorations(
      decorationIdsRef.current,
      [
        {
          range: {
            startLineNumber: position.lineNumber,
            startColumn: position.column,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          },
          options: {
            className: "mentor-remote-cursor",
            after: {
              content: ` ${remoteCursor.name || "Participant"}`,
              inlineClassName: "mentor-remote-cursor-label",
            },
            stickiness:
              1,
          },
        },
      ]
    );
  }, [remoteCursor, code]);

  async function runJavaScript() {
    const workerCode = `
      self.onmessage = async (event) => {
        const logs = [];

        const fakeConsole = {
          log: (...args) => logs.push(args.map(String).join(" ")),
          error: (...args) => logs.push(args.map(String).join(" ")),
          warn: (...args) => logs.push(args.map(String).join(" ")),
          info: (...args) => logs.push(args.map(String).join(" "))
        };

        try {
          const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
          const execute = new AsyncFunction("console", event.data);
          await execute(fakeConsole);

          self.postMessage({
            output: logs.join("\\n") || "Code executed successfully. No output.",
            isError: false
          });
        } catch (error) {
          self.postMessage({
            output: String(error),
            isError: true
          });
        }
      };
    `;

    const blob = new Blob([workerCode], {
      type: "application/javascript",
    });

    const workerUrl = URL.createObjectURL(blob);
    const worker = new Worker(workerUrl);

    return new Promise<void>((resolve) => {
      const timeout = window.setTimeout(() => {
        worker.terminate();
        URL.revokeObjectURL(workerUrl);
        onOutputChange("Execution timed out after 10 seconds.", true);
        resolve();
      }, 10000);

      worker.onmessage = (event) => {
        window.clearTimeout(timeout);
        worker.terminate();
        URL.revokeObjectURL(workerUrl);
        onOutputChange(event.data.output, event.data.isError);
        resolve();
      };

      worker.onerror = (event) => {
        window.clearTimeout(timeout);
        worker.terminate();
        URL.revokeObjectURL(workerUrl);
        onOutputChange(event.message || "JavaScript execution failed.", true);
        resolve();
      };

      worker.postMessage(code);
    });
  }

  async function runPython() {
    try {
      if (!window.loadPyodide) {
        const existingScript = document.querySelector(
          'script[data-pyodide="true"]'
        ) as HTMLScriptElement | null;

        if (!existingScript) {
          const script = document.createElement("script");
          script.src =
            "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js";
          script.async = true;
          script.dataset.pyodide = "true";
          document.body.appendChild(script);

          await new Promise<void>((resolve, reject) => {
            script.onload = () => resolve();
            script.onerror = () =>
              reject(new Error("Unable to load Python runtime."));
          });
        } else {
          await new Promise<void>((resolve, reject) => {
            const check = window.setInterval(() => {
              if (window.loadPyodide) {
                window.clearInterval(check);
                resolve();
              }
            }, 100);

            window.setTimeout(() => {
              window.clearInterval(check);
              reject(new Error("Python runtime loading timed out."));
            }, 30000);
          });
        }
      }

      if (!window.loadPyodide) {
        throw new Error("Python runtime is unavailable.");
      }

      const pyodide = await window.loadPyodide({
        indexURL:
          "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/",
      });

      pyodide.runPython(`
import sys
import io
_output_buffer = io.StringIO()
sys.stdout = _output_buffer
sys.stderr = _output_buffer
      `);

      try {
        await pyodide.runPythonAsync(code);

        const result = String(
          pyodide.runPython("_output_buffer.getvalue()")
        );

        onOutputChange(
          result || "Code executed successfully. No output.",
          false
        );
      } catch (error) {
        onOutputChange(String(error), true);
      }
    } catch (error) {
      onOutputChange(
        error instanceof Error ? error.message : String(error),
        true
      );
    }
  }

  async function handleRunCode() {
    if (isRunning) return;

    setIsRunning(true);
    onOutputChange("Running...", false);

    try {
      if (language === "javascript") {
        await runJavaScript();
      } else {
        await runPython();
      }
    } finally {
      setIsRunning(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-gray-700 bg-[#1e1e1e]">
      <style jsx global>{`
        .mentor-remote-cursor {
          border-left: 2px solid #f59e0b;
          margin-left: -1px;
        }

        .mentor-remote-cursor-label {
          color: #111827;
          background: #f59e0b;
          font-size: 11px;
          font-weight: 600;
          padding: 2px 5px;
          border-radius: 3px;
          margin-left: 4px;
        }
      `}</style>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-700 bg-gray-900 p-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-white">
            Code Editor
          </span>

          <select
            value={language}
            onChange={(event) =>
              onLanguageChange(event.target.value as Language)
            }
            className="rounded-md border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white"
          >
            <option value="javascript">JavaScript</option>
            <option value="python">Python</option>
          </select>
        </div>

        <button
          onClick={handleRunCode}
          disabled={isRunning}
          className="rounded-md bg-green-600 px-5 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isRunning ? "Running..." : "▶ Run Code"}
        </button>
      </div>

      <Editor
        height="400px"
        language={language}
        theme="vs-dark"
        value={code}
        onMount={handleEditorMount}
        onChange={(value) => onCodeChange(value || "")}
        options={{
          minimap: { enabled: false },
          fontSize: 14,
          automaticLayout: true,
          scrollBeyondLastLine: false,
          wordWrap: "on",
          padding: { top: 15 },
        }}
      />

      <div className="border-t border-gray-700 bg-[#111827]">
        <div className="flex items-center justify-between border-b border-gray-700 px-4 py-3">
          <h3 className="text-sm font-semibold text-white">
            Output
          </h3>

          <button
            onClick={() => onOutputChange("", false)}
            className="text-xs text-gray-400 hover:text-white"
          >
            Clear Output
          </button>
        </div>

        <pre
          className={`min-h-24 whitespace-pre-wrap break-words p-4 text-sm ${
            outputError ? "text-red-400" : "text-green-400"
          }`}
        >
          {output || "Run your code to see the output here."}
        </pre>
      </div>
    </div>
  );
}
